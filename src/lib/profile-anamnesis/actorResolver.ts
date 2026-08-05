import type { NextRequest } from 'next/server';
import { GraphKernelError } from '../graph-kernel';
import type { ProfileAnamnesisConfiguration } from './configuration';
import type { ActorScope } from './types';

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
  roles: ['identity_reviewer'],
};

export class DevelopmentDemoActorResolver implements ActorResolver {
  async resolve(_request: NextRequest, purpose: ActorPurpose): Promise<ActorScope> {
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

export function createActorResolver(configuration: ProfileAnamnesisConfiguration): ActorResolver {
  if (configuration.mode === 'development' && configuration.developmentDemoActor) {
    return new DevelopmentDemoActorResolver();
  }
  return new FailClosedActorResolver();
}

export const DEMO_OWNER = DEVELOPMENT_OWNER;
export const DEMO_REVIEWER = DEVELOPMENT_REVIEWER;
