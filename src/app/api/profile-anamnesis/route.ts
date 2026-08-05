import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError, isJsonObject } from '@/lib/graph-kernel';
import {
  DEMO_OWNER,
  DEMO_REVIEWER,
  getProfileAnamnesisServerRuntime,
} from '@/lib/profile-anamnesis/serverRuntime';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const profileId = request.nextUrl.searchParams.get('profileId');
    return NextResponse.json(await responseState(profileId ?? undefined));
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
    const { application } = await getProfileAnamnesisServerRuntime();
    const commandId = commandIdOf(body);
    switch (body.action) {
      case 'create_profile': {
        const profile = await application.createProfile(DEMO_OWNER, {
          commandId,
          name: stringOf(body, 'name'),
        });
        await application.selectProfile(DEMO_OWNER, { commandId: `${commandId}-select`, profileId: profile.id });
        return NextResponse.json(await responseState(profile.id));
      }
      case 'select_profile': {
        const profileId = stringOf(body, 'profileId');
        await application.selectProfile(DEMO_OWNER, { commandId, profileId });
        return NextResponse.json(await responseState(profileId));
      }
      case 'start_anamnesis': {
        const profileId = stringOf(body, 'profileId');
        await application.startAnamnesis(DEMO_OWNER, { commandId, profileId, locale: 'es' });
        return NextResponse.json(await responseState(profileId));
      }
      case 'submit_answer': {
        const profileId = stringOf(body, 'profileId');
        await application.submitInterviewAnswer(DEMO_OWNER, {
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
        return NextResponse.json(await responseState(profileId));
      }
      case 'cancel_anamnesis': {
        const profileId = stringOf(body, 'profileId');
        await application.cancelAnamnesis(DEMO_OWNER, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
          reason: optionalStringOf(body, 'notes') ?? 'Cancelado por el propietario del perfil.',
        });
        return NextResponse.json(await responseState(profileId));
      }
      case 'submit_identity_review': {
        const profileId = stringOf(body, 'profileId');
        await application.submitIdentityForReview(DEMO_OWNER, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          draftId: stringOf(body, 'draftId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
        });
        return NextResponse.json(await responseState(profileId));
      }
      case 'resolve_identity_review': {
        const profileId = stringOf(body, 'profileId');
        await application.resolveIdentityReview(DEMO_REVIEWER, {
          commandId,
          profileId,
          sessionId: stringOf(body, 'sessionId'),
          graphRunId: stringOf(body, 'graphRunId'),
          reviewTaskId: stringOf(body, 'reviewTaskId'),
          action: stringOf(body, 'reviewAction'),
          notes: optionalStringOf(body, 'notes'),
        });
        return NextResponse.json(await responseState(profileId));
      }
      default:
        throw new GraphKernelError('UI_COMMAND_NOT_ALLOWED', `Action ${body.action} is not allowed`);
    }
  } catch (error) {
    return errorResponse(error);
  }
}

async function responseState(profileId?: string) {
  const { application } = await getProfileAnamnesisServerRuntime();
  const profiles = await application.listProfiles(DEMO_OWNER);
  const selectedId = profileId ?? profiles.find((profile) => profile.selected)?.id;
  const projection = selectedId
    ? await application.retrieveCurrentInterviewState(DEMO_OWNER, selectedId)
    : undefined;
  const versions = selectedId
    ? await application.listProfileIdentityVersions(DEMO_OWNER, selectedId)
    : [];
  return { ok: true, profiles, projection, versions };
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
  return NextResponse.json(
    { ok: false, error: { code: kernelError.code, message: kernelError.message } },
    { status: kernelError.recoverable ? 409 : 400 },
  );
}
