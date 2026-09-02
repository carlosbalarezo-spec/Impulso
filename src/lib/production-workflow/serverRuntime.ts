import path from 'node:path';
import { GraphKernelError, InMemoryCheckpointStore, InMemoryEventStore } from '../graph-kernel';
import { getEditorialServerRuntime } from '../editorial-workflow/serverRuntime';
import { stableScriptVersionHash } from '../editorial-workflow/validation';
import { createActorResolver } from '../profile-anamnesis/actorResolver';
import { readProfileAnamnesisConfiguration, type ProfileAnamnesisConfiguration } from '../profile-anamnesis/configuration';
import { createPostgresProvider, type NodePostgresProvider } from '../profile-anamnesis/postgres';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import { ProfileAnamnesisPostgresMigrator } from '../profile-anamnesis/postgresMigrations';
import { PostgresProfileAnamnesisOperationalPersistence } from '../profile-anamnesis/postgresOperationalStores';
import type { ActorScope } from '../profile-anamnesis/types';
import { OpenMontageFileHandoffService } from '../openmontage-handoff/service';
import { loadVideoConfig } from '../video/config';
import { FFmpegService } from '../video/ffmpeg';
import { VideoAssetStorage } from '../video/storage';
import { DeterministicProductionAdapter } from './adapters';
import { ProductionApplicationService } from './application';
import { PostgresProductionDocumentStore } from './postgresDocumentStore';
import { DocumentProductionRepository, InMemoryProductionDocumentStore, type ProductionRepository } from './repository';
import type { ApprovedScriptPort, ProductionAdapter, ScriptVersionRecord } from './types';
import { CryptoProductionIdFactory, ProductionWorkflow } from './workflow';

export interface ProductionServerRuntime { application: ProductionApplicationService; openMontageHandoff: OpenMontageFileHandoffService; persistence: ProfileAnamnesisConfiguration['persistence']; close(): Promise<void> }
export interface CreateProductionRuntimeOptions {
  actor: ActorScope;
  configuration?: ProfileAnamnesisConfiguration;
  database?: PostgresTransactionProvider;
  scripts?: ApprovedScriptPort;
  adapter?: ProductionAdapter;
  handoff?: { storage: VideoAssetStorage; ffmpeg: FFmpegService; maxUploadBytes?: number };
}

const runtimes = new Map<string, Promise<ProductionServerRuntime>>();
let sharedProvider: NodePostgresProvider | undefined;

export function getProductionServerRuntime(actor: ActorScope): Promise<ProductionServerRuntime> {
  const configuration = readProfileAnamnesisConfiguration();
  const key = `${configuration.mode}:${configuration.persistence}:${actor.tenantId}`;
  let runtime = runtimes.get(key);
  if (!runtime) {
    const database = configuration.persistence === 'postgres' ? (sharedProvider ??= createPostgresProvider(configuration)) : undefined;
    runtime = createProductionServerRuntime({ actor, configuration, database });
    runtimes.set(key, runtime); void runtime.catch(() => { if (runtimes.get(key) === runtime) runtimes.delete(key); });
  }
  return runtime;
}

export async function createProductionServerRuntime(options: CreateProductionRuntimeOptions): Promise<ProductionServerRuntime> {
  const configuration = options.configuration ?? readProfileAnamnesisConfiguration();
  const now = () => new Date().toISOString(); const scripts = options.scripts ?? new EditorialApprovedScriptPort(); const adapter = options.adapter ?? new DeterministicProductionAdapter();
  if (configuration.persistence === 'memory') {
    const repository = new DocumentProductionRepository(new InMemoryProductionDocumentStore()); await repository.initialize();
    return compose(repository, scripts, adapter, now, { events: new InMemoryEventStore(), checkpoints: new InMemoryCheckpointStore() }, 'memory', async () => undefined, options.handoff);
  }
  const ownsDatabase = options.database === undefined; const database = options.database ?? createPostgresProvider(configuration);
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database); if (configuration.migrationMode === 'apply') await migrator.migrate(); else await migrator.validate();
    const repository = new DocumentProductionRepository(new PostgresProductionDocumentStore(database, options.actor.tenantId, now)); await repository.initialize();
    return compose(repository, scripts, adapter, now, { operational: new PostgresProfileAnamnesisOperationalPersistence(database) }, 'postgres', async () => { if (ownsDatabase && isNodeProvider(database)) await database.close(); }, options.handoff);
  } catch (error) { if (ownsDatabase && isNodeProvider(database)) await database.close().catch(() => undefined); throw error; }
}

export class EditorialApprovedScriptPort implements ApprovedScriptPort {
  async requireApprovedScript(actor: ActorScope, profileId: string, scriptVersionId: string): Promise<ScriptVersionRecord> {
    const scripts = await this.listApprovedScripts(actor, profileId); const script = scripts.find((item) => item.id === scriptVersionId);
    if (!script) throw new GraphKernelError('APPROVED_SCRIPT_VERSION_NOT_FOUND', 'An approved immutable ScriptVersion is required for Phase 5');
    const { immutableHash, ...unsigned } = script;
    if (stableScriptVersionHash(unsigned) !== immutableHash) throw new GraphKernelError('SCRIPT_VERSION_INTEGRITY_FAILURE', 'ScriptVersion immutable hash does not match its content');
    return script;
  }
  async listApprovedScripts(actor: ActorScope, profileId: string): Promise<ScriptVersionRecord[]> {
    const { application } = await getEditorialServerRuntime(actor); return (await application.retrieveWorkspace(actor, profileId)).scriptVersions;
  }
}

function compose(repository: ProductionRepository, scripts: ApprovedScriptPort, adapter: ProductionAdapter, now: () => string, stores: ConstructorParameters<typeof ProductionWorkflow>[5], persistence: ProductionServerRuntime['persistence'], close: () => Promise<void>, injectedHandoff?: CreateProductionRuntimeOptions['handoff']): ProductionServerRuntime {
  const workflow = new ProductionWorkflow(repository, scripts, adapter, new CryptoProductionIdFactory(), now, stores);
  const application = new ProductionApplicationService(repository, workflow, scripts, now);
  const video = loadVideoConfig();
  const handoff = injectedHandoff ?? {
    storage: new VideoAssetStorage({ rootPath: path.join(video.storagePath, 'openmontage-handoff') }),
    ffmpeg: new FFmpegService({ ffmpegPath: video.ffmpegPath, ffprobePath: video.ffprobePath, maxUploadBytes: video.maxUploadBytes }),
    maxUploadBytes: video.maxUploadBytes,
  };
  return { application, openMontageHandoff: new OpenMontageFileHandoffService(repository, scripts, application, handoff.storage, handoff.ffmpeg, now, handoff.maxUploadBytes), persistence, close };
}
function isNodeProvider(database: PostgresTransactionProvider): database is NodePostgresProvider { return 'close' in database && typeof database.close === 'function'; }
export async function resolveProductionActor(request: Parameters<ReturnType<typeof createActorResolver>['resolve']>[0], purpose: 'owner' | 'reviewer'): Promise<ActorScope> { return createActorResolver(readProfileAnamnesisConfiguration()).resolve(request, purpose); }
