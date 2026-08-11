import type { NextRequest } from 'next/server';
import { GraphKernelError } from '../graph-kernel';
import type { ProfileAnamnesisConfiguration } from './configuration';
import type { ActorScope } from './types';
import { readProductEntryConfiguration } from '../product-entry/configuration';
import { resolveProductActor } from '../product-entry/serverRuntime';

export type ActorPurpose = 'owner' | 'reviewer';

export interface ActorResolver {
  resolve(request: NextRequest, purpose: ActorPurpose): Promise<ActorScope>;
}

const DEVELOPMENT_OWNER: ActorScope = {
  tenantId: 'tenant-demo',
  userId: 'profile-owner-demo',
  roles: ['profile_owner'],
};

const DEVELOPMENT_REVIEWER: ActorScope = {
  tenantId: 'tenant-demo',
  userId: 'identity-reviewer-demo',
  roles: ['identity_reviewer', 'editorial_reviewer', 'script_reviewer', 'production_reviewer', 'production_operator'],
};

const ALPHA_OWNER: ActorScope = {
  tenantId: 'tenant-alpha-0-1-local',
  userId: 'profile-owner-alpha-local',
  roles: ['profile_owner'],
};

const ALPHA_REVIEWER: ActorScope = {
  tenantId: ALPHA_OWNER.tenantId,
  userId: 'identity-reviewer-alpha-local',
  roles: ['identity_reviewer', 'editorial_reviewer', 'script_reviewer', 'production_reviewer', 'production_operator'],
};

const UAT_OWNER: ActorScope = {
  tenantId: 'UAT-CALI-20260810',
  userId: 'UAT-CALI-20260810-owner',
  roles: ['profile_owner'],
};

const UAT_REVIEWER: ActorScope = {
  tenantId: UAT_OWNER.tenantId,
  userId: 'UAT-CALI-20260810-reviewer',
  roles: ['identity_reviewer', 'editorial_reviewer', 'script_reviewer', 'production_reviewer', 'production_operator'],
};

export class DevelopmentDemoActorResolver implements ActorResolver {
  constructor(
    private readonly alphaLocalDemo = false,
    private readonly uatLocalDemo = false,
  ) {}

  async resolve(_request: NextRequest, purpose: ActorPurpose): Promise<ActorScope> {
    if (this.uatLocalDemo) return purpose === 'reviewer' ? UAT_REVIEWER : UAT_OWNER;
    if (this.alphaLocalDemo) return purpose === 'reviewer' ? ALPHA_REVIEWER : ALPHA_OWNER;
    return purpose === 'reviewer' ? DEVELOPMENT_REVIEWER : DEVELOPMENT_OWNER;
  }
}

export class FailClosedActorResolver implements ActorResolver {
  async resolve(): Promise<never> {
    throw new GraphKernelError(
      'AUTHENTICATED_ACTOR_REQUIRED',
      'Authenticated actor context is unavailable for Profile Anamnesis',
    );
  }
}

export class ProductEntryActorResolver implements ActorResolver {
  async resolve(request: NextRequest, purpose: ActorPurpose): Promise<ActorScope> {
    return resolveProductActor(request, purpose);
  }
}

export function createActorResolver(configuration: ProfileAnamnesisConfiguration): ActorResolver {
  if (readProductEntryConfiguration().enabled) return new ProductEntryActorResolver();
  if (configuration.mode === 'development' && configuration.developmentDemoActor) {
    return new DevelopmentDemoActorResolver(configuration.alphaLocalDemo, configuration.uatLocalDemo);
  }
  return new FailClosedActorResolver();
}

export const DEMO_OWNER = DEVELOPMENT_OWNER;
export const DEMO_REVIEWER = DEVELOPMENT_REVIEWER;
export const ALPHA_DEMO_OWNER = ALPHA_OWNER;
export const ALPHA_DEMO_REVIEWER = ALPHA_REVIEWER;
export const UAT_DEMO_OWNER = UAT_OWNER;
export const UAT_DEMO_REVIEWER = UAT_REVIEWER;
