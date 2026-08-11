import crypto from 'crypto';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GraphKernelError } from '../graph-kernel';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import type { ProductEntryConfiguration } from './configuration';
import type { AuthenticatedUser, ProductSession, VerifiedExternalIdentity } from './types';

export const SESSION_COOKIE = 'impulso_session';
export const CSRF_COOKIE = 'impulso_csrf';
export const ACTIVE_IMPULSE_COOKIE = 'impulso_active_impulse';

export interface IdentityVerifier {
  readonly id: VerifiedExternalIdentity['provider'];
  verify(input?: string): Promise<VerifiedExternalIdentity>;
}

export class LocalUatIdentityVerifier implements IdentityVerifier {
  readonly id = 'local-uat' as const;
  constructor(private readonly configuration: ProductEntryConfiguration) {}

  async verify(): Promise<VerifiedExternalIdentity> {
    if (!this.configuration.localUatAuth || this.configuration.mode !== 'development') {
      throw authError('AUTH_PROVIDER_UNAVAILABLE', 'Local UAT authentication is disabled');
    }
    return {
      provider: 'local-uat',
      subject: 'UAT-CALI-20260810',
      displayName: 'Cali · UAT sintético',
      email: 'uat-cali-20260810@invalid.local',
      emailVerified: true,
    };
  }
}

export class FirebaseIdentityVerifier implements IdentityVerifier {
  readonly id = 'firebase' as const;
  constructor(private readonly configuration: ProductEntryConfiguration) {}

  async verify(idToken?: string): Promise<VerifiedExternalIdentity> {
    if (!this.configuration.firebase.configured || !idToken) {
      throw authError('AUTH_PROVIDER_NOT_CONFIGURED', 'Firebase Authentication is not configured');
    }
    const firebase = this.configuration.firebase;
    const app = getApps()[0] ?? initializeApp({
      projectId: firebase.projectId,
      credential: firebase.useApplicationDefaultCredentials
        ? applicationDefault()
        : cert({ projectId: firebase.projectId!, clientEmail: firebase.clientEmail!, privateKey: firebase.privateKey! }),
    });
    try {
      const decoded = await getAuth(app).verifyIdToken(idToken, true);
      return {
        provider: 'firebase',
        subject: decoded.uid,
        displayName: typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name.trim() : decoded.email ?? 'Usuario IMPULSO',
        email: decoded.email,
        emailVerified: decoded.email_verified === true,
      };
    } catch {
      throw authError('INVALID_IDENTITY_TOKEN', 'The Firebase identity token is invalid, expired, or revoked');
    }
  }
}

interface SessionRow {
  user_id: string;
  display_name: string;
  email: string | null;
  auth_provider: AuthenticatedUser['provider'];
  csrf_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
}

export class ProductSessionService {
  constructor(
    private readonly database: PostgresTransactionProvider,
    private readonly configuration: ProductEntryConfiguration,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async create(identity: VerifiedExternalIdentity): Promise<{ token: string; session: ProductSession }> {
    const userId = identity.provider === 'local-uat'
      ? 'user-uat-cali-20260810'
      : `user-${digest(`${identity.provider}:${identity.subject}`).slice(0, 32)}`;
    const token = randomToken();
    const csrfToken = randomToken();
    const createdAt = this.now();
    const expiresAt = new Date(createdAt.getTime() + (this.configuration.sessionTtlSeconds * 1000));
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO impulso_users (user_id, display_name, email, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'active', $4, $4)
         ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name,
           email = EXCLUDED.email, updated_at = EXCLUDED.updated_at`,
        [userId, identity.displayName, identity.email ?? null, createdAt.toISOString()],
      );
      const linked = await transaction.query<{ user_id: string }>(
        `INSERT INTO impulso_external_identities
           (provider, provider_subject, user_id, email, email_verified, linked_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (provider, provider_subject) DO UPDATE SET
           email = EXCLUDED.email, email_verified = EXCLUDED.email_verified
         RETURNING user_id`,
        [identity.provider, identity.subject, userId, identity.email ?? null, identity.emailVerified, createdAt.toISOString()],
      );
      if (linked.rows[0]?.user_id !== userId) {
        throw authError('IDENTITY_LINK_CONFLICT', 'The external identity is linked to a different internal User');
      }
      await transaction.query(
        `INSERT INTO impulso_auth_sessions
           (session_hash, user_id, csrf_hash, auth_provider, created_at, expires_at, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $5)`,
        [digest(token), userId, digest(csrfToken), identity.provider, createdAt.toISOString(), expiresAt.toISOString()],
      );
    });
    return {
      token,
      session: {
        user: { id: userId, displayName: identity.displayName, email: identity.email, provider: identity.provider },
        csrfToken,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async read(token?: string): Promise<ProductSession | undefined> {
    if (!token) return undefined;
    const result = await this.database.query<SessionRow>(
      `SELECT s.user_id, u.display_name, u.email, s.auth_provider, s.csrf_hash, s.expires_at, s.revoked_at
       FROM impulso_auth_sessions s
       JOIN impulso_users u ON u.user_id = s.user_id
       WHERE s.session_hash = $1 AND u.status = 'active'`,
      [digest(token)],
    );
    const row = result.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= this.now().getTime()) return undefined;
    return {
      user: { id: row.user_id, displayName: row.display_name, email: row.email ?? undefined, provider: row.auth_provider },
      csrfToken: row.csrf_hash,
      expiresAt: timestamp(row.expires_at),
    };
  }

  async assertCsrf(token: string | undefined, csrfToken: string | undefined): Promise<ProductSession> {
    const session = await this.read(token);
    if (!session) throw authError('AUTHENTICATED_SESSION_REQUIRED', 'An active authenticated session is required');
    if (!csrfToken || !timingSafeEqual(digest(csrfToken), session.csrfToken)) {
      throw authError('CSRF_VALIDATION_FAILED', 'The CSRF token is missing or invalid');
    }
    return session;
  }

  async revoke(token?: string): Promise<void> {
    if (!token) return;
    await this.database.query(
      'UPDATE impulso_auth_sessions SET revoked_at = $2 WHERE session_hash = $1 AND revoked_at IS NULL',
      [digest(token), this.now().toISOString()],
    );
  }
}

export function freshCsrfToken(): string { return randomToken(); }
export function tokenDigest(value: string): string { return digest(value); }

function randomToken(): string { return crypto.randomBytes(32).toString('base64url'); }
function digest(value: string): string { return crypto.createHash('sha256').update(value).digest('hex'); }
function timingSafeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function timestamp(value: Date | string): string { return value instanceof Date ? value.toISOString() : value; }
function authError(code: string, message: string): GraphKernelError { return new GraphKernelError(code, message); }
