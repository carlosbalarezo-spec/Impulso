import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/profile-anamnesis/route';
import {
  assertUsableSavedConfiguration,
  credentialReuseDecision,
  MODEL_SETTINGS_UPDATED_EVENT,
  SESSION_CREDENTIAL_REENTRY_MESSAGE,
} from '../app/model-settings-policy';
import type {
  CurrentInterviewProjection,
  IdentityVersionRecord,
  ProfileSummaryProjection,
} from '../lib/profile-anamnesis';

interface SuccessResponse {
  ok: true;
  profiles: ProfileSummaryProjection[];
  projection?: CurrentInterviewProjection;
  versions: IdentityVersionRecord[];
}

interface ErrorResponse {
  ok: false;
  error: { code: string; message: string };
}

type BoundaryResponse = SuccessResponse | ErrorResponse;

process.env.PROFILE_ANAMNESIS_MODE = 'development';
process.env.PROFILE_ANAMNESIS_PERSISTENCE = 'memory';
process.env.PROFILE_ANAMNESIS_DEVELOPMENT_DEMO = 'true';

let commandSequence = 0;

async function command(action: string, payload: Record<string, unknown> = {}) {
  commandSequence += 1;
  const request = new NextRequest('http://localhost/api/profile-anamnesis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, commandId: `boundary-command-${commandSequence}`, ...payload }),
  });
  const response = await POST(request);
  return {
    status: response.status,
    body: await response.json() as BoundaryResponse,
  };
}

async function main() {
  const created = await command('create_profile', { name: 'Perfil accesible' });
  assert.equal(created.status, 200);
  assert(created.body.ok && created.body.projection);
  const profileId = created.body.projection.profile.id;
  assert.equal(created.body.profiles.find((profile) => profile.id === profileId)?.selected, true);

  let current = await successful(command('start_anamnesis', { profileId }));
  assert(current.projection?.pendingQuestion);
  assert.equal(current.projection.pendingReview?.gateId, 'interview_answer_gate');

  const answers = [
    'Mi propósito es enseñar decisiones sostenibles con evidencia.',
    'Busco transformar confusión en criterio para equipos pequeños.',
    'Nuestra voz es clara, sobria y responsable con la seguridad.',
    'Los valores centrales son rigor, cuidado y honestidad.',
    'La identidad visual debe ser serena y accesible.',
    'Las fuentes deben ser verificables y transparentes.',
  ];
  for (const answer of answers) {
    const projection = current.projection;
    if (!projection || projection.draft) break;
    assert(projection.session && projection.pendingQuestion && projection.pendingReview);
    current = await successful(command('submit_answer', {
      profileId,
      sessionId: projection.session.id,
      graphRunId: projection.session.graphRunId,
      reviewTaskId: projection.pendingReview.id,
      questionId: projection.pendingQuestion.id,
      answer,
    }));
  }

  let projection = current.projection;
  assert(projection?.session && projection.draft && projection.pendingReview);
  assert.equal(projection.pendingReview.gateId, 'identity_draft_submission_gate');
  current = await successful(command('submit_identity_review', {
    profileId,
    sessionId: projection.session.id,
    graphRunId: projection.session.graphRunId,
    draftId: projection.draft.id,
    reviewTaskId: projection.pendingReview.id,
  }));
  projection = current.projection;
  assert.equal(projection?.pendingReview?.gateId, 'identity_approval_gate');

  assert(projection?.session && projection.draft && projection.pendingReview);
  const firstDraftId = projection.draft.id;
  current = await successful(command('resolve_identity_review', {
    profileId,
    sessionId: projection.session.id,
    graphRunId: projection.session.graphRunId,
    reviewTaskId: projection.pendingReview.id,
    reviewAction: 'request_revision',
    notes: 'purpose: expresar el propósito con mayor precisión.',
  }));
  projection = current.projection;
  assert(projection?.draft && projection.pendingReview && projection.session);
  assert.notEqual(projection.draft.id, firstDraftId);
  assert.equal(projection.draft.parentDraftId, firstDraftId);
  assert.equal(projection.pendingReview.gateId, 'identity_approval_gate');
  current = await successful(command('resolve_identity_review', {
    profileId,
    sessionId: projection.session.id,
    graphRunId: projection.session.graphRunId,
    reviewTaskId: projection.pendingReview.id,
    reviewAction: 'approve',
    notes: 'Evidencia revisada.',
  }));
  assert(current.projection?.approvedIdentity);
  assert.equal(current.projection.profile.status, 'eligible');
  assert.equal(current.versions.length, 1);

  const arbitraryStatus = await command('set_status', { profileId, status: 'eligible' });
  assert.equal(arbitraryStatus.status, 400);
  assert(!arbitraryStatus.body.ok && arbitraryStatus.body.error.code === 'UI_COMMAND_NOT_ALLOWED');

  const clientSource = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'profile-anamnesis-client.tsx'), 'utf8');
  const modelSettingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'model-settings-panel.tsx'), 'utf8');
  const modelSettingsRouteSource = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'api', 'model-settings', 'route.ts'), 'utf8');
  const radialDirectory = path.join(process.cwd(), 'src', 'app', 'identity-radial');
  const experienceSource = fs.readFileSync(path.join(radialDirectory, 'identity-radial-experience.tsx'), 'utf8');
  const navigatorSource = fs.readFileSync(path.join(radialDirectory, 'radial-ring-navigator.tsx'), 'utf8');
  const panelSource = fs.readFileSync(path.join(radialDirectory, 'radial-context-panel.tsx'), 'utf8');
  const modelStatusChipSource = fs.readFileSync(path.join(radialDirectory, 'model-status-chip.tsx'), 'utf8');
  const radialSource = `${clientSource}\n${experienceSource}\n${navigatorSource}\n${panelSource}`;
  const cssSource = `${fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8')}\n${fs.readFileSync(path.join(radialDirectory, 'identity-radial.module.css'), 'utf8')}`;
  assert.match(experienceSource, /<label htmlFor="radial-interview-answer">/);
  assert.match(clientSource, /aria-live="polite"/);
  assert.match(navigatorSource, /dimensiones desarrolladas/);
  assert.match(clientSource, /className="skip-link"/);
  assert.doesNotMatch(radialSource, /dangerouslySetInnerHTML/);
  assert.match(cssSource, /@media \(max-width: 640px\)/);
  assert.match(cssSource, /:focus-visible/);
  assert.match(cssSource, /min-height: 50px/);
  assert.match(navigatorSource, /<button/);
  assert.match(navigatorSource, /onKeyDown=/);
  assert.doesNotMatch(navigatorSource, /role="button"/);

  const expiredSession = {
    id: 'credential-expired', providerId: 'openrouter', storageMode: 'session' as const, available: false,
  };
  assert.deepEqual(credentialReuseDecision({
    apiKey: '', activeCredentialId: expiredSession.id, credentials: [expiredSession],
  }), { kind: 'require_reentry', message: SESSION_CREDENTIAL_REENTRY_MESSAGE });
  assert.throws(
    () => assertUsableSavedConfiguration({
      configuration: { credentialId: expiredSession.id }, credentials: [expiredSession],
    }),
    new RegExp(SESSION_CREDENTIAL_REENTRY_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  );
  const availableSession = { ...expiredSession, id: 'credential-current', available: true };
  assert.deepEqual(credentialReuseDecision({
    apiKey: '', activeCredentialId: availableSession.id, credentials: [availableSession],
  }), { kind: 'reuse', credentialId: availableSession.id });
  assert.doesNotThrow(() => assertUsableSavedConfiguration({
    configuration: { credentialId: availableSession.id }, credentials: [availableSession],
  }));
  assert.match(modelSettingsSource, /credentialReuseDecision\(\{ apiKey, activeCredentialId: activeCredential, credentials: providerCredentials \}\)/);
  const usabilityGate = modelSettingsSource.indexOf('assertUsableSavedConfiguration(body);');
  const successBanner = modelSettingsSource.indexOf("setMessage({ kind: 'success', text: 'Configuración guardada.");
  assert(usabilityGate >= 0 && successBanner > usabilityGate);
  assert.match(modelSettingsSource, /Reintroduce la API key/);
  assert.match(modelSettingsSource, /window\.dispatchEvent\(new Event\(MODEL_SETTINGS_UPDATED_EVENT\)\)/);
  assert.match(modelStatusChipSource, /window\.addEventListener\(MODEL_SETTINGS_UPDATED_EVENT, load\)/);
  assert.equal(MODEL_SETTINGS_UPDATED_EVENT, 'impulso:model-settings-updated');
  assert.doesNotMatch(modelSettingsRouteSource, /case 'probe_openrouter_pinned_route/);

  console.log('[PASS] app boundary: profile creation and selection use typed services');
  console.log('[PASS] app boundary: adaptive interview reaches a reviewable structured draft');
  console.log('[PASS] app boundary: durable revision and approval complete through allowlisted commands');
  console.log('[PASS] app boundary: arbitrary workflow status mutation is rejected');
  console.log('[PASS] UI boundary: safe text rendering and semantic form labels are present');
  console.log('[PASS] UI boundary: keyboard focus, touch targets, and mobile layout are explicit');
  console.log('[PASS] UI boundary: an expired Session-only credential is never reused without a new key');
  console.log('[PASS] UI boundary: the success banner is gated by an available returned credential');
  console.log('[PASS] UI boundary: active-model surfaces refresh from the authoritative server projection');
  console.log('[PASS] API boundary: temporary OpenRouter inference probes are not exposed by the model-settings route');
  console.log('Profile Anamnesis application/UI boundary tests: 10 passed, 0 failed.');
}

async function successful(pending: ReturnType<typeof command>): Promise<SuccessResponse> {
  const result = await pending;
  assert.equal(result.status, 200, result.body.ok ? undefined : `${result.body.error.code}: ${result.body.error.message}`);
  assert(result.body.ok, result.body.ok ? undefined : `${result.body.error.code}: ${result.body.error.message}`);
  return result.body;
}

void main();
