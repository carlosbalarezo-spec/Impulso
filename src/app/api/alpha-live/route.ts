import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError, isJsonObject } from '@/lib/graph-kernel';
import { getModelGatewayServerRuntime } from '@/lib/model-gateway/runtime';
import { createActorResolver } from '@/lib/profile-anamnesis/actorResolver';
import { readProfileAnamnesisConfiguration } from '@/lib/profile-anamnesis/configuration';
import { getProfileAnamnesisServerRuntime } from '@/lib/profile-anamnesis/serverRuntime';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const actor = await resolveOwner(request);
    const runtimeValue = await getModelGatewayServerRuntime(actor);
    const graphRunId = optionalQuery(request, 'graphRunId');
    const profileId = optionalQuery(request, 'profileId');
    const nodeId = optionalQuery(request, 'nodeId');
    const status = await runtimeValue.liveValidation.status(actor);
    const reportRequested = request.nextUrl.searchParams.get('report') === 'true';
    const report = reportRequested || graphRunId || profileId || nodeId
      ? await runtimeValue.liveValidation.report(actor, { graphRunId, profileId, nodeId })
      : undefined;
    const domainReport = profileId && graphRunId
      ? await profileRunReport(actor, profileId, graphRunId)
      : undefined;
    return NextResponse.json({
      ok: true,
      pilot: 'Alpha 0.3 - Live Intelligence Pilot',
      status,
      report: report ? { ...report, domain: domainReport, humanQualityEvaluation: 'open' } : undefined,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

async function profileRunReport(actor: { tenantId: string; userId: string; roles: string[] }, profileId: string, graphRunId: string) {
  const runtimeValue = await getProfileAnamnesisServerRuntime(actor);
  const projection = await runtimeValue.application.retrieveCurrentInterviewState(actor, profileId);
  const belongsToProjection = projection.session?.graphRunId === graphRunId || projection.approvedIdentity?.sourceGraphRunId === graphRunId;
  if (!belongsToProjection) {
    throw new GraphKernelError('LIVE_VALIDATION_RUN_SCOPE_MISMATCH', 'The requested run does not belong to the active Profile projection');
  }
  const timeline = runtimeValue.operationalQueries
    ? await runtimeValue.operationalQueries.readTimeline(actor.tenantId, profileId, graphRunId)
    : [];
  const commitLatencies = timeline
    .filter((event) => event.type === 'model_call_completed' && event.nodeRunId)
    .map((event) => {
      const committed = timeline.find((candidate) => (
        candidate.type === 'node_completed' && candidate.nodeRunId === event.nodeRunId && candidate.sequence > event.sequence
      ));
      return committed ? Math.max(0, Date.parse(committed.occurredAt) - Date.parse(event.occurredAt)) : undefined;
    })
    .filter((value): value is number => value !== undefined);
  return {
    gapsDetected: projection.gaps.length,
    contradictionsDetected: projection.contradictions.length,
    interviewTurns: projection.turns.length,
    identitySynthesisOutcome: projection.draft ? 'draft_created' : 'not_created',
    reviewTaskOutcome: projection.approvedIdentity
      ? 'approved'
      : projection.pendingReview?.gateId === 'identity_approval_gate'
        ? projection.pendingReview.status
        : projection.draft ? 'draft_not_submitted' : 'not_reached',
    approvedIdentityVersionId: projection.approvedIdentity?.id,
    graphStatus: projection.graph?.status ?? (projection.approvedIdentity ? 'completed' : 'not_active'),
    graphCommitLatencyMs: summarizeLatencies(commitLatencies),
  };
}

function summarizeLatencies(values: number[]) {
  const ordered = [...values].sort((left, right) => left - right);
  return {
    observations: ordered.length,
    median: percentile(ordered, 0.5),
    p95: percentile(ordered, 0.95),
    maximum: ordered.at(-1) ?? 0,
  };
}

function percentile(values: number[], value: number): number {
  if (values.length === 0) return 0;
  return values[Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * value) - 1))] ?? 0;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveOwner(request);
    const body = await request.json() as unknown;
    if (!isJsonObject(body) || typeof body.action !== 'string') {
      throw new GraphKernelError('INVALID_LIVE_VALIDATION_COMMAND', 'A typed live-validation action is required');
    }
    const runtimeValue = await getModelGatewayServerRuntime(actor);
    if (body.action !== 'synthetic_smoke') {
      throw new GraphKernelError('LIVE_VALIDATION_ACTION_NOT_ALLOWED', 'The requested live-validation action is not allowed');
    }
    const smoke = await runtimeValue.liveValidation.runSyntheticSmoke(actor, body.costAcknowledged === true);
    return NextResponse.json({
      ok: true,
      pilot: 'Alpha 0.3 - Live Intelligence Pilot',
      smoke,
      status: await runtimeValue.liveValidation.status(actor),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

async function resolveOwner(request: NextRequest) {
  const configuration = readProfileAnamnesisConfiguration();
  if (!configuration.liveProviderValidation) {
    throw new GraphKernelError('LIVE_VALIDATION_DISABLED', 'Alpha live-provider validation is not enabled in this local runtime');
  }
  return createActorResolver(configuration).resolve(request, 'owner');
}

function optionalQuery(request: NextRequest, name: string): string | undefined {
  const value = request.nextUrl.searchParams.get(name)?.trim();
  if (!value) return undefined;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,191}$/.test(value)) {
    throw new GraphKernelError('INVALID_LIVE_VALIDATION_QUERY', `${name} is invalid`);
  }
  return value;
}

function errorResponse(error: unknown) {
  const safe = error instanceof GraphKernelError
    ? error
    : new GraphKernelError('LIVE_VALIDATION_REQUEST_FAILED', 'Live validation request failed safely');
  const status = safe.code.includes('DATABASE') || safe.code.includes('MIGRATION')
    ? 503
    : safe.code.includes('RATE_LIMIT') || safe.code.includes('PROVIDER')
      ? 502
      : safe.code.includes('AUTHENTICATED') ? 401 : 400;
  return NextResponse.json({ ok: false, error: { code: safe.code, message: safe.message } }, { status });
}
