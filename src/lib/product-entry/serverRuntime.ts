import type { NextRequest } from 'next/server';
import { GraphKernelError } from '../graph-kernel';
import { readProfileAnamnesisConfiguration } from '../profile-anamnesis/configuration';
import { createPostgresProvider, type NodePostgresProvider } from '../profile-anamnesis/postgres';
import { ProfileAnamnesisPostgresMigrator } from '../profile-anamnesis/postgresMigrations';
import type { ActorScope } from '../profile-anamnesis/types';
import { ProductEntryApplicationService } from './application';
import { ACTIVE_IMPULSE_COOKIE, CSRF_COOKIE, ProductSessionService, SESSION_COOKIE } from './auth';
import { readProductEntryConfiguration, type ProductEntryConfiguration } from './configuration';

export interface ProductEntryRuntime {
  configuration: ProductEntryConfiguration;
  sessions: ProductSessionService;
  application: ProductEntryApplicationService;
  database: NodePostgresProvider;
}

let runtimePromise: Promise<ProductEntryRuntime> | undefined;

export function getProductEntryRuntime(): Promise<ProductEntryRuntime> {
  runtimePromise ??= createRuntime();
  void runtimePromise.catch(() => { runtimePromise = undefined; });
  return runtimePromise;
}

async function createRuntime(): Promise<ProductEntryRuntime> {
  const profileConfiguration = readProfileAnamnesisConfiguration();
  const configuration = readProductEntryConfiguration();
  if (!configuration.enabled || profileConfiguration.persistence !== 'postgres') {
    throw new GraphKernelError('PRODUCT_ENTRY_UNAVAILABLE', 'The PostgreSQL product entry gate is unavailable');
  }
  const database = createPostgresProvider(profileConfiguration);
  const migrator = new ProfileAnamnesisPostgresMigrator(database);
  if (profileConfiguration.migrationMode === 'apply') await migrator.migrate(); else await migrator.validate();
  return {
    configuration,
    sessions: new ProductSessionService(database, configuration),
    application: new ProductEntryApplicationService(database),
    database,
  };
}

export async function resolveProductActor(request: NextRequest, purpose: 'owner' | 'reviewer'): Promise<ActorScope> {
  const runtime = await getProductEntryRuntime();
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  const csrfCookie = request.cookies.get(CSRF_COOKIE)?.value;
  const csrfHeader = request.headers.get('x-impulso-csrf') ?? undefined;
  const session = request.method === 'GET' || request.method === 'HEAD'
    ? await runtime.sessions.read(sessionToken)
    : csrfCookie && csrfHeader === csrfCookie
      ? await runtime.sessions.assertCsrf(sessionToken, csrfHeader)
      : undefined;
  const impulseId = request.cookies.get(ACTIVE_IMPULSE_COOKIE)?.value;
  if (!session || !impulseId) {
    throw new GraphKernelError('AUTHENTICATED_ACTOR_REQUIRED', 'Select an authorized Impulse before accessing its domain');
  }
  return runtime.application.resolveActor(session.user.id, impulseId, purpose);
}
