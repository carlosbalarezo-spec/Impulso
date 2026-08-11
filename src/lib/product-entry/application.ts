import crypto from 'crypto';
import { GraphKernelError } from '../graph-kernel';
import type { ActorScope } from '../profile-anamnesis/types';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import type { AuthenticatedUser, FilePolicy, ImpulseCatalogCard, MembershipRole } from './types';

interface CatalogRow {
  impulse_id: string;
  tenant_id: string;
  name: string;
  description: string;
  file_policy: FilePolicy;
  updated_at: Date | string;
  role: MembershipRole;
  local_state: string;
  drive_state: string;
  sync_state: string;
  document_json: unknown;
}

export class ProductEntryApplicationService {
  constructor(private readonly database: PostgresTransactionProvider, private readonly now: () => string = () => new Date().toISOString()) {}

  async list(userId: string): Promise<ImpulseCatalogCard[]> {
    const rows = (await this.database.query<CatalogRow>(
      `SELECT i.impulse_id, i.tenant_id, i.name, i.description, i.file_policy, i.updated_at,
              m.role, fm.local_state, fm.drive_state, fm.sync_state, d.document_json
       FROM impulse_memberships m
       JOIN impulses i ON i.impulse_id = m.impulse_id
       LEFT JOIN impulse_file_manifests fm ON fm.impulse_id = i.impulse_id
       LEFT JOIN profile_anamnesis_documents d ON d.tenant_id = i.tenant_id
       WHERE m.user_id = $1 AND m.status = 'active' AND i.ownership_status = 'CLAIMED'
       ORDER BY i.updated_at DESC, i.impulse_id`,
      [userId],
    )).rows;
    return rows.map(toCard);
  }

  async create(user: AuthenticatedUser, input: { name: string; description?: string; filePolicy: FilePolicy }): Promise<string> {
    const name = requiredText(input.name, 'Impulse name', 120);
    const description = optionalText(input.description, 500);
    assertFilePolicy(input.filePolicy);
    const impulseId = `impulse-${crypto.randomUUID()}`;
    const tenantId = `tenant-${crypto.randomUUID()}`;
    const now = this.now();
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO impulses (impulse_id, tenant_id, name, description, file_policy, ownership_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'CLAIMED', $6, $6)`,
        [impulseId, tenantId, name, description, input.filePolicy, now],
      );
      await transaction.query(
        `INSERT INTO impulse_memberships (impulse_id, user_id, role, status, created_at, updated_at)
         VALUES ($1, $2, 'owner', 'active', $3, $3)`,
        [impulseId, user.id, now],
      );
      await transaction.query(
        `INSERT INTO impulse_file_manifests
          (impulse_id, manifest_version, manifest_json, local_state, drive_state, sync_state, updated_at)
         VALUES ($1, 1, $2::jsonb, $3, $4, 'SIN_REPLICA', $5)`,
        [
          impulseId,
          JSON.stringify(defaultManifest(impulseId)),
          input.filePolicy === 'DRIVE' ? 'NO_APLICA' : 'DESCONECTADO',
          input.filePolicy === 'LOCAL' ? 'NO_APLICA' : 'NO_CONFIGURADO',
          now,
        ],
      );
    });
    return impulseId;
  }

  async update(userId: string, impulseId: string, input: { name?: string; description?: string; filePolicy?: FilePolicy }): Promise<void> {
    await this.assertRole(userId, impulseId, ['owner', 'editor']);
    const updates: string[] = [];
    const values: unknown[] = [impulseId, this.now()];
    if (input.name !== undefined) { values.push(requiredText(input.name, 'Impulse name', 120)); updates.push(`name = $${values.length}`); }
    if (input.description !== undefined) { values.push(optionalText(input.description, 500)); updates.push(`description = $${values.length}`); }
    if (input.filePolicy !== undefined) { assertFilePolicy(input.filePolicy); values.push(input.filePolicy); updates.push(`file_policy = $${values.length}`); }
    if (!updates.length) return;
    await this.database.query(`UPDATE impulses SET ${updates.join(', ')}, updated_at = $2 WHERE impulse_id = $1`, values);
  }

  async assertRole(userId: string, impulseId: string, allowed: MembershipRole[]): Promise<{ tenantId: string; role: MembershipRole }> {
    const row = (await this.database.query<{ tenant_id: string; role: MembershipRole }>(
      `SELECT i.tenant_id, m.role FROM impulse_memberships m
       JOIN impulses i ON i.impulse_id = m.impulse_id
       WHERE m.user_id = $1 AND m.impulse_id = $2 AND m.status = 'active' AND i.ownership_status = 'CLAIMED'`,
      [userId, impulseId],
    )).rows[0];
    if (!row || !allowed.includes(row.role)) {
      throw new GraphKernelError('IMPULSE_ACCESS_DENIED', 'The authenticated User cannot access this Impulse');
    }
    return { tenantId: row.tenant_id, role: row.role };
  }

  async resolveActor(userId: string, impulseId: string, purpose: 'owner' | 'reviewer'): Promise<ActorScope> {
    const membership = await this.assertRole(
      userId,
      impulseId,
      purpose === 'reviewer' ? ['owner', 'reviewer'] : ['owner', 'editor'],
    );
    const compatibility = purpose === 'owner' ? await this.database.query<{ owner_user_id: string }>(
      `SELECT profile->>'ownerUserId' AS owner_user_id
       FROM impulse_profiles ip
       JOIN profile_anamnesis_documents d ON d.tenant_id = ip.tenant_id,
       LATERAL jsonb_array_elements(d.document_json->'profiles') AS profile
       WHERE ip.impulse_id = $1 AND profile->>'id' = ip.profile_id
       ORDER BY ip.linked_at LIMIT 1`,
      [impulseId],
    ) : undefined;
    return {
      tenantId: membership.tenantId,
      userId: compatibility?.rows[0]?.owner_user_id || userId,
      roles: purpose === 'reviewer'
        ? ['identity_reviewer', 'editorial_reviewer', 'script_reviewer', 'production_reviewer', 'production_operator']
        : ['profile_owner'],
    };
  }

  async markLocalState(userId: string, impulseId: string, state: 'CONECTADO' | 'REQUIERE_RECONEXION'): Promise<void> {
    await this.assertRole(userId, impulseId, ['owner', 'editor']);
    await this.database.query(
      `UPDATE impulse_file_manifests SET local_state = $3,
       sync_state = CASE WHEN $3 = 'CONECTADO' THEN 'PENDIENTE' ELSE 'DEGRADADO' END,
       updated_at = $2 WHERE impulse_id = $1`,
      [impulseId, this.now(), state],
    );
  }

  async markDriveState(userId: string, impulseId: string, state: 'CONECTADO' | 'DESCONECTADO' | 'REQUIERE_RECONEXION'): Promise<void> {
    await this.assertRole(userId, impulseId, ['owner', 'editor']);
    await this.database.query(
      `UPDATE impulse_file_manifests SET drive_state = $3,
       sync_state = CASE
         WHEN $3 = 'CONECTADO' THEN 'PENDIENTE'
         WHEN $3 = 'REQUIERE_RECONEXION' THEN 'DEGRADADO'
         ELSE 'SIN_REPLICA'
       END,
       updated_at = $2 WHERE impulse_id = $1`,
      [impulseId, this.now(), state],
    );
  }
}

function toCard(row: CatalogRow): ImpulseCatalogCard {
  const document = parseDocument(row.document_json);
  const profiles = document.profiles.map((profile) => ({ id: profile.id, name: profile.name, status: profile.status }));
  const identityCount = document.identityVersions.length;
  const maturity = identityCount > 0 ? 'Identidad aprobada' : document.turns.length > 0 ? 'Anamnesis en curso' : profiles.length > 0 ? 'Perfil creado' : 'Nuevo';
  const activity = [timestamp(row.updated_at), ...document.profiles.map((profile) => profile.updatedAt)].sort().at(-1)!;
  return {
    id: row.impulse_id,
    name: row.name,
    description: row.description,
    role: row.role,
    profiles,
    maturity,
    lastActivity: activity,
    filePolicy: row.file_policy,
    localState: row.local_state ?? 'DESCONECTADO',
    driveState: row.drive_state ?? 'NO_CONFIGURADO',
    syncState: row.sync_state ?? 'SIN_REPLICA',
  };
}

function parseDocument(value: unknown): { profiles: Array<{ id: string; name: string; status: string; updatedAt: string }>; turns: unknown[]; identityVersions: unknown[] } {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!parsed || typeof parsed !== 'object') return { profiles: [], turns: [], identityVersions: [] };
  const record = parsed as Record<string, unknown>;
  return {
    profiles: Array.isArray(record.profiles) ? record.profiles as Array<{ id: string; name: string; status: string; updatedAt: string }> : [],
    turns: Array.isArray(record.turns) ? record.turns : [],
    identityVersions: Array.isArray(record.identityVersions) ? record.identityVersions : [],
  };
}

function defaultManifest(impulseId: string) {
  return { schemaVersion: 1, impulseId, entries: [], directories: ['assets', 'sources', 'evidence', 'editorial-packages', 'approved-scripts', 'production-packages', 'media-versions', 'snapshots'] };
}
function requiredText(value: string, label: string, max: number): string {
  const text = value.trim();
  if (!text || text.length > max) throw new GraphKernelError('INVALID_PRODUCT_INPUT', `${label} must contain 1-${max} characters`);
  return text;
}
function optionalText(value: string | undefined, max: number): string {
  const text = value?.trim() ?? '';
  if (text.length > max) throw new GraphKernelError('INVALID_PRODUCT_INPUT', `Description cannot exceed ${max} characters`);
  return text;
}
function assertFilePolicy(value: string): asserts value is FilePolicy {
  if (!['LOCAL', 'DRIVE', 'HYBRID'].includes(value)) throw new GraphKernelError('INVALID_PRODUCT_INPUT', 'Invalid file policy');
}
function timestamp(value: Date | string): string { return value instanceof Date ? value.toISOString() : value; }
