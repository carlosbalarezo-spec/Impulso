import { GraphKernelError, InMemoryCheckpointStore, InMemoryEventStore } from '../graph-kernel';
import { createActorResolver } from '../profile-anamnesis/actorResolver';
import { readProfileAnamnesisConfiguration, type ProfileAnamnesisConfiguration } from '../profile-anamnesis/configuration';
import { createPostgresProvider, type NodePostgresProvider } from '../profile-anamnesis/postgres';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import { ProfileAnamnesisPostgresMigrator } from '../profile-anamnesis/postgresMigrations';
import { PostgresProfileAnamnesisOperationalPersistence } from '../profile-anamnesis/postgresOperationalStores';
import { getProfileAnamnesisServerRuntime } from '../profile-anamnesis/serverRuntime';
import type { ActorScope } from '../profile-anamnesis/types';
import { EditorialApplicationService } from './application';
import { PostgresEditorialDocumentStore } from './postgresDocumentStore';
import {
  DocumentEditorialRepository,
  InMemoryEditorialDocumentStore,
  type EditorialRepository,
} from './repository';
import type { IdentityEligibilityPort } from './types';
import { CryptoEditorialIdFactory, EditorialWorkflow } from './workflow';

export interface EditorialServerRuntime {
  application: EditorialApplicationService;
  persistence: ProfileAnamnesisConfiguration['persistence'];
  close(): Promise<void>;
}

export interface CreateEditorialRuntimeOptions {
  actor: ActorScope;
  configuration?: ProfileAnamnesisConfiguration;
  database?: PostgresTransactionProvider;
  identityEligibility?: IdentityEligibilityPort;
}

const runtimes = new Map<string, Promise<EditorialServerRuntime>>();
let sharedProvider: NodePostgresProvider | undefined;

export function getEditorialServerRuntime(actor: ActorScope): Promise<EditorialServerRuntime> {
  const configuration = readProfileAnamnesisConfiguration();
  const key = `${configuration.mode}:${configuration.persistence}:${actor.tenantId}`;
  let runtime = runtimes.get(key);
  if (!runtime) {
    const database = configuration.persistence === 'postgres'
      ? (sharedProvider ??= createPostgresProvider(configuration))
      : undefined;
    runtime = createEditorialServerRuntime({ actor, configuration, database });
    runtimes.set(key, runtime);
    void runtime.catch(() => {
      if (runtimes.get(key) === runtime) runtimes.delete(key);
    });
  }
  return runtime;
}

export async function createEditorialServerRuntime(options: CreateEditorialRuntimeOptions): Promise<EditorialServerRuntime> {
  const configuration = options.configuration ?? readProfileAnamnesisConfiguration();
  const now = () => new Date().toISOString();
  const ids = new CryptoEditorialIdFactory();
  const identityEligibility = options.identityEligibility ?? new ProfileIdentityEligibilityPort();
  if (configuration.persistence === 'memory') {
    const repository = new DocumentEditorialRepository(new InMemoryEditorialDocumentStore());
    await repository.initialize();
    return compose(repository, identityEligibility, ids, now, {
      events: new InMemoryEventStore(),
      checkpoints: new InMemoryCheckpointStore(),
    }, 'memory', async () => undefined);
  }
  const ownsDatabase = options.database === undefined;
  const database = options.database ?? createPostgresProvider(configuration);
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    if (configuration.migrationMode === 'apply') await migrator.migrate();
    else await migrator.validate();
    const repository = new DocumentEditorialRepository(
      new PostgresEditorialDocumentStore(database, options.actor.tenantId, now),
    );
    await repository.initialize();
    const operational = new PostgresProfileAnamnesisOperationalPersistence(database);
    return compose(
      repository,
      identityEligibility,
      ids,
      now,
      { operational },
      'postgres',
      async () => {
        if (ownsDatabase && isNodeProvider(database)) await database.close();
      },
    );
  } catch (error) {
    if (ownsDatabase && isNodeProvider(database)) await database.close().catch(() => undefined);
    throw error;
  }
}

class ProfileIdentityEligibilityPort implements IdentityEligibilityPort {
  async requireEligible(actor: ActorScope, profileId: string) {
    const { application } = await getProfileAnamnesisServerRuntime(actor);
    try {
      const identity = await application.retrieveApprovedIdentity(actor, profileId);
      return { id: identity.id, version: identity.version };
    } catch (error) {
      if (error instanceof GraphKernelError && error.code === 'APPROVED_IDENTITY_NOT_FOUND') {
        throw new GraphKernelError('PROFILE_NOT_EDITORIAL_ELIGIBLE', 'An active approved IdentityVersion is required for Phase 4');
      }
      throw error;
    }
  }
}

function compose(
  repository: EditorialRepository,
  identityEligibility: IdentityEligibilityPort,
  ids: CryptoEditorialIdFactory,
  now: () => string,
  stores: ConstructorParameters<typeof EditorialWorkflow>[3],
  persistence: EditorialServerRuntime['persistence'],
  close: () => Promise<void>,
): EditorialServerRuntime {
  const workflow = new EditorialWorkflow(repository, ids, now, stores);
  return {
    application: new EditorialApplicationService(repository, workflow, identityEligibility, now),
    persistence,
    close,
  };
}

function isNodeProvider(database: PostgresTransactionProvider): database is NodePostgresProvider {
  return 'close' in database && typeof database.close === 'function';
}

export async function resolveEditorialActor(
  request: Parameters<ReturnType<typeof createActorResolver>['resolve']>[0],
  purpose: 'owner' | 'reviewer',
): Promise<ActorScope> {
  return createActorResolver(readProfileAnamnesisConfiguration()).resolve(request, purpose);
}
