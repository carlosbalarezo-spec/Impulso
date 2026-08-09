import { randomUUID } from 'node:crypto';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import { createPostgresProvider, type NodePostgresProvider } from '../profile-anamnesis/postgres';
import { ProfileAnamnesisPostgresMigrator } from '../profile-anamnesis/postgresMigrations';
import {
  readProfileAnamnesisConfiguration,
  type ProfileAnamnesisConfiguration,
} from '../profile-anamnesis/configuration';
import type { ActorScope } from '../profile-anamnesis/types';
import { createDefaultModelAdapters, type ModelHttpClient } from './adapters';
import {
  OpenRouterCatalogDiscoveryService,
  OpenRouterModelCatalogClient,
  type ModelCatalogRepository,
} from './catalog';
import { ModelConfigurationService } from './configurationService';
import { DefaultZeroCostModelPolicy } from './defaultPolicy';
import { DefaultModelCapabilityProbe, DefaultModelGateway } from './gateway';
import { OpenRouterModelMetadataVerifier } from './openRouter';
import { PostgresModelGatewayRepository } from './persistence';
import { ReasoningPolicy } from './policies';
import {
  OpenRouterEndpointMetadataClient,
  RequestShapeZeroCostValidationService,
} from './requestShapePricing';
import { LiveProviderValidationService } from './liveValidation';
import { DefaultModelCapabilityRegistry, DefaultModelProviderRegistry } from './registry';
import { Aes256GcmCipher, readSecretKeyring, ServerSecretVault } from './secrets';
import type { ModelCapabilityRegistry, ModelExecutionAuditRepository, ModelGateway, ModelProviderRegistry, SecretVault } from './types';

const MODEL_GATEWAY_PROCESS_INSTANCE_ID = randomUUID();

export interface ModelGatewayRuntime {
  configurations: ModelConfigurationService;
  gateway: ModelGateway;
  providers: ModelProviderRegistry;
  capabilities: ModelCapabilityRegistry;
  vault: SecretVault;
  audits: ModelExecutionAuditRepository;
  liveValidation: LiveProviderValidationService;
  defaultPolicy: DefaultZeroCostModelPolicy;
  catalogDiscovery: OpenRouterCatalogDiscoveryService;
  catalogs: ModelCatalogRepository;
  requestShapeValidation: RequestShapeZeroCostValidationService;
  close(): Promise<void>;
}

export async function createModelGatewayRuntime(input: {
  database: PostgresTransactionProvider;
  configuration: ProfileAnamnesisConfiguration;
  http?: ModelHttpClient;
  ownsDatabase?: boolean;
}): Promise<ModelGatewayRuntime> {
  const repository = new PostgresModelGatewayRepository(input.database);
  const providers = new DefaultModelProviderRegistry(createDefaultModelAdapters(input.http));
  const capabilities = new DefaultModelCapabilityRegistry();
  const keyring = readSecretKeyring(process.env, input.configuration.mode);
  const vault = new ServerSecretVault(repository, keyring ? new Aes256GcmCipher(keyring) : undefined);
  const probe = new DefaultModelCapabilityProbe(providers);
  const openRouterMetadata = new OpenRouterModelMetadataVerifier(input.http);
  const openRouterCatalog = new OpenRouterModelCatalogClient(input.http);
  const openRouterEndpoints = new OpenRouterEndpointMetadataClient(input.http);
  const configurations = new ModelConfigurationService(
    repository,
    vault,
    providers,
    capabilities,
    probe,
    undefined,
    openRouterMetadata,
  );
  const defaultPolicy = new DefaultZeroCostModelPolicy();
  const catalogDiscovery = new OpenRouterCatalogDiscoveryService(
    repository,
    providers,
    repository,
    openRouterCatalog,
  );
  const requestShapeValidation = new RequestShapeZeroCostValidationService(
    repository,
    providers,
    vault,
    repository,
    repository,
    openRouterEndpoints,
  );
  const gateway = new DefaultModelGateway(
    providers,
    capabilities,
    vault,
    repository,
    new ReasoningPolicy(),
    () => new Date().toISOString(),
    repository,
    MODEL_GATEWAY_PROCESS_INSTANCE_ID,
  );
  const liveValidation = new LiveProviderValidationService(
    configurations,
    gateway,
    providers,
    capabilities,
    repository,
  );
  return {
    configurations,
    gateway,
    providers,
    capabilities,
    vault,
    audits: repository,
    liveValidation,
    defaultPolicy,
    catalogDiscovery,
    catalogs: repository,
    requestShapeValidation,
    close: async () => {
      if (input.ownsDatabase && isNodeProvider(input.database)) await input.database.close();
    },
  };
}

let sharedModelProvider: NodePostgresProvider | undefined;
let sharedRuntimePromise: Promise<ModelGatewayRuntime> | undefined;

export function getModelGatewayServerRuntime(actor: ActorScope): Promise<ModelGatewayRuntime> {
  void actor;
  if (!sharedRuntimePromise) {
    const configuration = readProfileAnamnesisConfiguration();
    const database = (sharedModelProvider ??= createPostgresProvider(configuration));
    sharedRuntimePromise = prepareRuntime(database, configuration).catch((error) => {
      sharedRuntimePromise = undefined;
      throw error;
    });
  }
  return sharedRuntimePromise;
}

async function prepareRuntime(
  database: PostgresTransactionProvider,
  configuration: ProfileAnamnesisConfiguration,
): Promise<ModelGatewayRuntime> {
  const migrator = new ProfileAnamnesisPostgresMigrator(database);
  if (configuration.migrationMode === 'apply') await migrator.migrate();
  else await migrator.validate();
  return createModelGatewayRuntime({ database, configuration });
}

function isNodeProvider(database: PostgresTransactionProvider): database is NodePostgresProvider {
  return 'close' in database && typeof database.close === 'function';
}
