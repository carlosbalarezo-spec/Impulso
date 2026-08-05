import {
  InMemoryCheckpointStore,
  InMemoryEventStore,
} from '../graph-kernel';
import { ProfileAnamnesisApplicationService } from './application';
import { DeterministicAnamnesisCapabilities } from './capabilities';
import {
  CryptoProfileAnamnesisIdFactory,
  ProfileAnamnesisWorkflow,
} from './workflow';
import {
  DocumentProfileAnamnesisRepository,
  InMemoryProfileAnamnesisDocumentStore,
} from './repository';
import type { ActorScope } from './types';

export const DEMO_OWNER: ActorScope = {
  tenantId: 'tenant-demo',
  userId: 'profile-owner-demo',
  roles: ['profile_owner'],
};

export const DEMO_REVIEWER: ActorScope = {
  tenantId: 'tenant-demo',
  userId: 'identity-reviewer-demo',
  roles: ['identity_reviewer'],
};

export interface ProfileAnamnesisServerRuntime {
  application: ProfileAnamnesisApplicationService;
}

let runtimePromise: Promise<ProfileAnamnesisServerRuntime> | undefined;

/**
 * Local product-preview composition. Production deployments must inject the
 * PostgreSQL document store and durable Phase 2 event/checkpoint stores.
 */
export function getProfileAnamnesisServerRuntime(): Promise<ProfileAnamnesisServerRuntime> {
  runtimePromise ??= createRuntime();
  return runtimePromise;
}

async function createRuntime(): Promise<ProfileAnamnesisServerRuntime> {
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
  };
}
