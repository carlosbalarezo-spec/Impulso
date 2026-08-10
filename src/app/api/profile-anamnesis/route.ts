import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError, isJsonObject } from '@/lib/graph-kernel';
import { createActorResolver } from '@/lib/profile-anamnesis/actorResolver';
import { readProfileAnamnesisConfiguration } from '@/lib/profile-anamnesis/configuration';
import { getProfileAnamnesisServerRuntime } from '@/lib/profile-anamnesis/serverRuntime';
import type { ProfileAnamnesisApplicationService } from '@/lib/profile-anamnesis/application';
import type { ActorScope } from '@/lib/profile-anamnesis/types';
import { getModelGatewayServerRuntime } from '@/lib/model-gateway/runtime';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const { actor, configuration } = await resolveActor(request, 'owner');
    const { application } = await getProfileAnamnesisServerRuntime(actor);
    const profileId = request.nextUrl.searchParams.get('profileId');
    return NextResponse.json(await responseState(application, actor, configuration, profileId ?? undefined));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as unknown;
    if (!isJsonObject(body) || typeof body.action !== 'string') {
      throw new GraphKernelError('INVALID_UI_COMMAND', 'A typed action is required');
    }
    const { actor, configuration } = await resolveActor(
      request,
      body.action === 'resolve_identity_review' ? 'reviewer' : 'owner',
    );
    const { application } = await getProfileAnamnesisServerRuntime(actor);
    const commandId = commandIdOf(body);
    switch (body.action) {
      case 'create_profile': {
        const profile = await application.createProfile(actor, {
          commandId,
          name: stringOf(body, 'name'),
        });
        await application.selectProfile(actor, { commandId: `${commandId}-select`, profileId: profile.id });
        return NextResponse.json(await responseState(application, actor, configuration, profile.id));
      }
      case 'select_profile': {
        const profileId = stringOf(body, 'profileId');
        await application.selectProfile(actor, { commandId, profileId });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      case 'start_anamnesis': {
        const profileId = stringOf(body, 'profileId');
        if (configuration.liveProviderValidation) {
          if (body.providerDataConsent !== true) {
            throw new GraphKernelError('MODEL_DATA_ROUTING_CONSENT_REQUIRED', 'Explicit consent is required before a live-validation interview can start');
          }
          const modelRuntime = await getModelGatewayServerRuntime(actor);
          const live = await modelRuntime.liveValidation.status(actor);
          if (live.provenanceMode === 'real_provider') {
            if (!live.readyForHumanAnamnesis) {
              throw new GraphKernelError('MODEL_LIVE_SMOKE_REQUIRED', 'Complete the current synthetic Lane A before sending interview data');
            }
          }
        }
        await application.startAnamnesis(actor, { commandId, profileId, locale: 'es' });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      case 'submit_answer': {
        const profileId = stringOf(body, 'profileId');
        await application.submitInterviewAnswer(actor, {
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
          answer: {
            kind: 'text',
            text: stringOf(body, 'answer'),
            clientAnswerId: commandId,
            questionId: stringOf(body, 'questionId'),
          },
        });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      case 'cancel_anamnesis': {
        const profileId = stringOf(body, 'profileId');
        await application.cancelAnamnesis(actor, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
          reason: optionalStringOf(body, 'notes') ?? 'Cancelado por el propietario del perfil.',
        });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      case 'submit_identity_review': {
        const profileId = stringOf(body, 'profileId');
        await application.submitIdentityForReview(actor, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          draftId: stringOf(body, 'draftId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
        });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      case 'resolve_identity_review': {
        const profileId = stringOf(body, 'profileId');
        await application.resolveIdentityReview(actor, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
          action: stringOf(body, 'reviewAction'),
          notes: optionalStringOf(body, 'notes'),
        });
        return NextResponse.json(await responseState(application, actor, configuration, profileId));
      }
      default:
        throw new GraphKernelError('UI_COMMAND_NOT_ALLOWED', `Action ${body.action} is not allowed`);
    }
  } catch (error) {
    return errorResponse(error);
  }
}

async function responseState(
  application: ProfileAnamnesisApplicationService,
  actor: ActorScope,
  configuration: ReturnType<typeof readProfileAnamnesisConfiguration>,
  profileId?: string,
) {
  const profiles = await application.listProfiles(actor);
  const selectedId = profileId ?? profiles.find((profile) => profile.selected)?.id;
  const projection = selectedId
    ? await application.retrieveCurrentInterviewState(actor, selectedId)
    : undefined;
  const versions = selectedId
    ? await application.listProfileIdentityVersions(actor, selectedId)
    : [];
  return {
    ok: true,
    environment: browserEnvironment(configuration),
    profiles,
    projection,
    versions,
  };
}

async function resolveActor(request: NextRequest, purpose: 'owner' | 'reviewer') {
  const configuration = readProfileAnamnesisConfiguration();
  const actor = await createActorResolver(configuration).resolve(request, purpose);
  return { actor, configuration };
}

function browserEnvironment(configuration: ReturnType<typeof readProfileAnamnesisConfiguration>) {
  return {
    label: configuration.liveProviderValidation ? 'Alpha 0.3 Live Intelligence Pilot' : configuration.alphaLocalDemo ? 'Alpha 0.2 local demo' : 'Development demo',
    persistence: configuration.persistence,
    interviewEngine: 'deterministic_demo_or_byok' as const,
    serverOwnedActor: configuration.developmentDemoActor,
    liveProviderValidation: configuration.liveProviderValidation,
    contextLabel: configuration.uatLocalDemo ? 'UAT-CALI-20260810' : undefined,
  };
}

function commandIdOf(body: Record<string, unknown>): string {
  const value = stringOf(body, 'commandId');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/.test(value)) {
    throw new GraphKernelError('INVALID_UI_COMMAND', 'commandId is invalid');
  }
  return value;
}

function stringOf(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new GraphKernelError('INVALID_UI_COMMAND', `${key} is required`);
  }
  return value.trim();
}

function optionalStringOf(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new GraphKernelError('INVALID_UI_COMMAND', `${key} must be text`);
  return value.trim() || undefined;
}

function errorResponse(error: unknown) {
  const kernelError = error instanceof GraphKernelError
    ? error
    : new GraphKernelError('PROFILE_ANAMNESIS_REQUEST_FAILED', 'The request could not be completed');
  const status = kernelError.code === 'AUTHENTICATED_ACTOR_REQUIRED'
    ? 401
    : kernelError.code.includes('DATABASE') || kernelError.code.includes('MIGRATION')
      ? 503
      : kernelError.recoverable ? 409 : 400;
  return NextResponse.json(
    { ok: false, error: { code: kernelError.code, message: kernelError.message } },
    { status },
  );
}
