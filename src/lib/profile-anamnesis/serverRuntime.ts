import {
  GraphKernelError,
  InMemoryCheckpointStore,
  InMemoryEventStore,
} from '../graph-kernel';
import { ProfileAnamnesisApplicationService } from './application';
import { DeterministicAnamnesisCapabilities } from './capabilities';
import {
  readProfileAnamnesisConfiguration,
  type ProfileAnamnesisConfiguration,
} from './configuration';
import { checkProfileAnamnesisPostgresHealth, type ProfileAnamnesisHealthResult } from './postgresHealth';
import {
  CryptoProfileAnamnesisIdFactory,
  ProfileAnamnesisWorkflow,
} from './workflow';
import {
  DocumentProfileAnamnesisRepository,
  InMemoryProfileAnamnesisDocumentStore,
} from './repository';
import { PostgresProfileAnamnesisDocumentStore, type PostgresTransactionProvider } from './postgresDocumentStore';
import { createPostgresProvider, type NodePostgresProvider } from './postgres';
import { ProfileAnamnesisPostgresMigrator } from './postgresMigrations';
import { PostgresProfileAnamnesisOperationalPersistence } from './postgresOperationalStores';
import { PostgresGraphOperationalQueryService } from './postgresOperationalQuery';
import type { ProfileAnamnesisOperationalTelemetry } from './operationalTelemetry';
import { StructuredProfileAnamnesisTelemetry } from './operationalTelemetry';
import type { ActorScope } from './types';
import { ConfiguredAnamnesisCapabilities } from '../model-gateway/anamnesis';
import { createModelGatewayRuntime, type ModelGatewayRuntime } from '../model-gateway/runtime';

export interface ProfileAnamnesisServerRuntime {
  application: ProfileAnamnesisApplicationService;
  mode: ProfileAnamnesisConfiguration['mode'];
  persistence: ProfileAnamnesisConfiguration['persistence'];
  operationalQueries?: PostgresGraphOperationalQueryService;
  health?: ProfileAnamnesisHealthResult;
  modelGateway?: ModelGatewayRuntime;
  close(): Promise<void>;
}

export interface CreateProfileAnamnesisRuntimeOptions {
  actor: ActorScope;
  configuration?: ProfileAnamnesisConfiguration;
  database?: PostgresTransactionProvider;
  telemetry?: ProfileAnamnesisOperationalTelemetry;
}

const runtimePromises = new Map<string, Promise<ProfileAnamnesisServerRuntime>>();
let sharedProvider: NodePostgresProvider | undefined;

/**
 * Request composition cache. Only connections and service objects are cached;
 * PostgreSQL remains the operational authority for every production record.
 */
export function getProfileAnamnesisServerRuntime(
  actor: ActorScope,
): Promise<ProfileAnamnesisServerRuntime> {
  const configuration = readProfileAnamnesisConfiguration();
  const key = `${configuration.mode}:${configuration.persistence}:${actor.tenantId}`;
  let runtime = runtimePromises.get(key);
  if (!runtime) {
    const database = configuration.persistence === 'postgres'
      ? (sharedProvider ??= createPostgresProvider(configuration))
      : undefined;
    runtime = createProfileAnamnesisServerRuntime({ actor, configuration, database });
    runtimePromises.set(key, runtime);
    void runtime.catch(() => {
      if (runtimePromises.get(key) === runtime) runtimePromises.delete(key);
    });
  }
  return runtime;
}

export async function createProfileAnamnesisServerRuntime(
  options: CreateProfileAnamnesisRuntimeOptions,
): Promise<ProfileAnamnesisServerRuntime> {
  const configuration = options.configuration ?? readProfileAnamnesisConfiguration();
  if (configuration.persistence === 'memory') {
    return createMemoryRuntime(configuration);
  }
  const ownsDatabase = options.database === undefined;
  const database = options.database ?? createPostgresProvider(configuration);
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    if (configuration.migrationMode === 'apply') await migrator.migrate();
    else await migrator.validate();
    const health = await checkProfileAnamnesisPostgresHealth(database);
    if (!health.ok) {
      throw new GraphKernelError(
        'PROFILE_ANAMNESIS_DATABASE_NOT_READY',
        'Profile Anamnesis PostgreSQL health checks failed',
        true,
      );
    }
    const ids = new CryptoProfileAnamnesisIdFactory();
    const now = () => new Date().toISOString();
    const repository = new DocumentProfileAnamnesisRepository(
      new PostgresProfileAnamnesisDocumentStore(database, options.actor.tenantId, now),
    );
    await repository.initialize();
    const operational = new PostgresProfileAnamnesisOperationalPersistence(
      database,
      options.telemetry ?? new StructuredProfileAnamnesisTelemetry(),
    );
    const modelGateway = await createModelGatewayRuntime({ database, configuration });
    const configuredWorkflow = new ProfileAnamnesisWorkflow(
      repository,
      new ConfiguredAnamnesisCapabilities(
        modelGateway.configurations,
        modelGateway.gateway,
        new DeterministicAnamnesisCapabilities(ids, now),
        ids,
        now,
        configuration.deterministicModelDemo,
        configuration.liveProviderValidation,
      ),
      ids,
      now,
      { operational },
    );
    return {
      application: new ProfileAnamnesisApplicationService(repository, configuredWorkflow),
      mode: configuration.mode,
      persistence: 'postgres',
      operationalQueries: new PostgresGraphOperationalQueryService(database),
      health,
      modelGateway,
      close: async () => {
        if (ownsDatabase && isNodeProvider(database)) await database.close();
      },
    };
  } catch (error) {
    if (ownsDatabase && isNodeProvider(database)) await database.close().catch(() => undefined);
    throw error;
  }
}

async function createMemoryRuntime(configuration: ProfileAnamnesisConfiguration): Promise<ProfileAnamnesisServerRuntime> {
  const ids = new CryptoProfileAnamnesisIdFactory();
  const now = () => new Date().toISOString();
  const repository = new DocumentProfileAnamnesisRepository(
    new InMemoryProfileAnamnesisDocumentStore(),
  );
  await repository.initialize();
  const workflow = new ProfileAnamnesisWorkflow(
    repository,
    new DeterministicAnamnesisCapabilities(ids, now),
    ids,
    now,
    {
      events: new InMemoryEventStore(),
      checkpoints: new InMemoryCheckpointStore(),
    },
  );
  return {
    application: new ProfileAnamnesisApplicationService(repository, workflow),
    mode: configuration.mode,
    persistence: 'memory',
    close: async () => undefined,
  };
}

function isNodeProvider(database: PostgresTransactionProvider): database is NodePostgresProvider {
  return 'close' in database && typeof database.close === 'function';
}
