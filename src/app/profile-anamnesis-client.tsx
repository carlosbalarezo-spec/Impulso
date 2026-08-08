'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  CurrentInterviewProjection,
  IdentityField,
  IdentityPackage,
  IdentityVersionRecord,
  ProfileSummaryProjection,
} from '@/lib/profile-anamnesis';
import ModelSettingsPanel from './model-settings-panel';

interface UiState {
  ok: true;
  environment?: BrowserEnvironment;
  profiles: ProfileSummaryProjection[];
  projection?: CurrentInterviewProjection;
  versions: IdentityVersionRecord[];
}

interface BrowserEnvironment {
  label: string;
  persistence: 'memory' | 'postgres';
  interviewEngine: 'deterministic_demo_or_byok';
  serverOwnedActor: boolean;
}

interface UiError {
  ok: false;
  error: { code: string; message: string };
}

type ApiResult = UiState | UiError;

const IDENTITY_FIELDS: Array<{ key: keyof IdentityPackage; label: string }> = [
  { key: 'purpose', label: 'Propósito' },
  { key: 'underlyingImpulse', label: 'Impulso de fondo' },
  { key: 'audienceTransformation', label: 'Transformación prometida' },
  { key: 'audienceSegments', label: 'Audiencias' },
  { key: 'positioning', label: 'Posicionamiento' },
  { key: 'mission', label: 'Misión' },
  { key: 'vision', label: 'Visión' },
  { key: 'values', label: 'Valores' },
  { key: 'voice', label: 'Voz' },
  { key: 'toneBoundaries', label: 'Límites de tono' },
  { key: 'narrativeTerritories', label: 'Territorios narrativos' },
  { key: 'prohibitedThemes', label: 'Temas prohibidos' },
  { key: 'editorialPrinciples', label: 'Principios editoriales' },
  { key: 'sourcePolicy', label: 'Política de fuentes' },
  { key: 'safetyConstraints', label: 'Restricciones de seguridad' },
  { key: 'visualIdentityBrief', label: 'Brief visual' },
  { key: 'colorGuidance', label: 'Guía de color' },
  { key: 'typographyGuidance', label: 'Guía tipográfica' },
];

export default function ProfileAnamnesisClient() {
  const [state, setState] = useState<UiState>({
    ok: true,
    profiles: [],
    versions: [],
  });
  const [profileName, setProfileName] = useState('');
  const [answer, setAnswer] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string; diagnostic?: string }>();
  const commandCounter = useRef(0);
  const commandNamespace = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch('/api/profile-anamnesis', { cache: 'no-store', signal });
      const result = await response.json() as ApiResult;
      if (result.ok) setState(result);
      else setMessage({
        kind: 'error',
        text: userErrorMessage(result.error.code),
        diagnostic: `${result.error.code}: ${result.error.message}`,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage({
        kind: 'error',
        text: 'No se pudo conectar con el servicio local de Anamnesis. Verifica el estado de Alpha 0.1.',
        diagnostic: 'NETWORK_OR_SERVICE_UNAVAILABLE',
      });
    } finally {
      if (!signal?.aborted) {
        setBusy(false);
        setInitialLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  const projection = state.projection;
  const pending = projection?.pendingReview;
  const session = projection?.session;

  async function command(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage(undefined);
    commandCounter.current += 1;
    try {
      const response = await fetch('/api/profile-anamnesis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          commandId: `ui-${commandNamespace}-${commandCounter.current}`,
          ...payload,
        }),
      });
      const accepted = await receive(response);
      if (accepted) setMessage({ kind: 'success', text: successMessage(action, payload) });
      return accepted;
    } catch {
      setMessage({ kind: 'error', text: 'La operación no pudo completarse.', diagnostic: 'REQUEST_FAILED' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function receive(response: Response): Promise<boolean> {
    const result = await response.json() as ApiResult;
    if (!result.ok) {
      setMessage({
        kind: 'error',
        text: userErrorMessage(result.error.code),
        diagnostic: `${result.error.code}: ${result.error.message}`,
      });
      return false;
    }
    setState(result);
    return true;
  }

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await command('create_profile', { name: profileName })) setProfileName('');
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projection?.pendingQuestion || !session || !pending) return;
    if (await command('submit_answer', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      reviewTaskId: pending.id,
      questionId: projection.pendingQuestion.id,
      answer,
    })) setAnswer('');
  }

  async function resolveReview(reviewAction: 'approve' | 'reject' | 'request_revision' | 'cancel') {
    if (!projection || !session || !pending) return;
    if (await command('resolve_identity_review', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      reviewTaskId: pending.id,
      reviewAction,
      notes: reviewNotes,
    })) setReviewNotes('');
  }

  return (
    <main className="app-shell">
      <a className="skip-link" href="#workspace">Saltar al espacio de trabajo</a>
      <header className="topbar">
        <div>
          <p className="eyebrow">IMPULSO · Identidad antes que contenido</p>
          <h1>Profile Anamnesis</h1>
        </div>
        <div className="environment-note" aria-label="Entorno Alpha local">
          <span aria-hidden="true" />
          <div>
            <strong>{state.environment?.label ?? 'Verificando entorno local'}</strong>
            <small>{state.environment
              ? `${persistenceLabel(state.environment.persistence)} · gateway BYOK configurable`
              : 'Comprobando persistencia…'}</small>
          </div>
        </div>
      </header>

      <ModelSettingsPanel />

      <div className="shell-grid">
        <aside className="profile-rail" aria-labelledby="profiles-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Contexto</p>
              <h2 id="profiles-heading">Perfiles</h2>
            </div>
            <span className="count-badge">{state.profiles.length}</span>
          </div>

          <form className="create-profile" onSubmit={createProfile}>
            <label htmlFor="profile-name">Nuevo perfil</label>
            <div className="inline-form">
              <input
                id="profile-name"
                value={profileName}
                onChange={(event) => setProfileName(event.target.value)}
                minLength={2}
                maxLength={120}
                placeholder="Nombre del perfil"
                required
              />
              <button type="submit" disabled={busy}>Crear</button>
            </div>
          </form>

          <nav aria-label="Selector de perfil">
            <ul className="profile-list">
              {state.profiles.map((profile) => (
                <li key={profile.id}>
                  <button
                    className={profile.selected ? 'profile-button selected' : 'profile-button'}
                    aria-current={profile.selected ? 'page' : undefined}
                    disabled={busy}
                    onClick={() => void command('select_profile', { profileId: profile.id })}
                  >
                    <span>{profile.name}</span>
                    <small>{statusLabel(profile.lifecycleStatus)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <p className="rail-note">Cambiar de perfil vuelve a consultar únicamente el contexto aislado de ese perfil.</p>
        </aside>

        <section id="workspace" className="workspace" aria-busy={busy}>
          <div className="sr-status" role="status" aria-live="polite">
            {busy ? 'Procesando…' : message?.kind === 'success' ? message.text : ''}
          </div>
          {message && (
            <div className={`notice ${message.kind}`} role={message.kind === 'error' ? 'alert' : undefined}>
              <span>{message.text}</span>
              {message.kind === 'error' && <button className="button-secondary notice-action" disabled={busy} onClick={() => void load()}>Reintentar conexión</button>}
              {message.diagnostic && <details className="notice-diagnostic"><summary>Detalle diagnóstico</summary><code>{message.diagnostic}</code></details>}
            </div>
          )}
          {initialLoading ? (
            <LoadingWorkspace />
          ) : !projection ? (
            <EmptyWorkspace />
          ) : (
            <>
              <section className="workspace-hero">
                <div>
                  <p className="eyebrow">Perfil seleccionado</p>
                  <h2>{projection.profile.name}</h2>
                  <p>{projection.progress.description}</p>
                </div>
                <div className="hero-status">
                  <span className={`status-pill status-${projection.profile.status}`}>{statusLabel(projection.profile.status)}</span>
                  <small>Persistencia: {persistenceLabel(state.environment?.persistence)}</small>
                  <small>Entrevista: {projection.session ? sessionStatusLabel(projection.session.status) : 'sin sesión activa'}</small>
                  {projection.pendingQuestion && <a className="button-link" href="#current-interview">Continuar entrevista</a>}
                </div>
              </section>

              <section className="progress-card" aria-labelledby="progress-heading">
                <div>
                  <p className="eyebrow">Progreso del flujo determinista</p>
                  <h3 id="progress-heading">Cobertura de identidad</h3>
                </div>
                <strong>{projection.progress.coveredDimensions} / {projection.progress.totalDimensions}</strong>
                <progress
                  aria-label="Dimensiones de identidad con evidencia"
                  max={projection.progress.totalDimensions}
                  value={projection.progress.coveredDimensions}
                />
                <p>No es un cuestionario fijo: reglas deterministas eligen la siguiente pregunta según evidencia, brechas y contradicciones.</p>
              </section>

              {!session && !projection.approvedIdentity && (
                <section className="primary-card start-card">
                  <p className="eyebrow">Paso siguiente</p>
                  <h3>Construir identidad con evidencia</h3>
                  <p>La entrevista conserva cada respuesta como declaración del usuario. Las hipótesis siguen separadas hasta la aprobación humana.</p>
                  <button disabled={busy} onClick={() => void command('start_anamnesis', { profileId: projection.profile.id })}>
                    Comenzar Anamnesis
                  </button>
                </section>
              )}

              {projection.pendingQuestion && session && pending?.gateId === 'interview_answer_gate' && (
                <section id="current-interview" className="primary-card question-card" aria-labelledby="question-heading">
                  <p className="artifact-label user">Entrada del usuario</p>
                  <h3 id="question-heading">{projection.pendingQuestion.text}</h3>
                  <p className="question-rationale">{projection.pendingQuestion.rationale}</p>
                  <form onSubmit={submitAnswer}>
                    <label htmlFor="interview-answer">Tu respuesta</label>
                    <textarea
                      id="interview-answer"
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      minLength={1}
                      maxLength={8000}
                      rows={6}
                      required
                    />
                    <div className="button-row">
                      <button type="submit" disabled={busy || !answer.trim()}>Guardar y continuar</button>
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={busy}
                        onClick={() => void command('cancel_anamnesis', {
                          profileId: projection.profile.id,
                          sessionId: session.id,
                          graphRunId: session.graphRunId,
                          reviewTaskId: pending.id,
                        })}
                      >
                        Cancelar entrevista
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {projection.turns.length > 0 && (
                <details className="history-card">
                  <summary>Respuestas preservadas ({projection.turns.length})</summary>
                  <ol>
                    {projection.turns.map((turn) => <li key={turn.id}><span>Declaración del usuario</span>{turn.answer}</li>)}
                  </ol>
                </details>
              )}

              <EvidenceWorkspace projection={projection} />

              {projection.draft && (
                <IdentityCard title={`Borrador de identidad · revisión ${projection.draft.revision}`} identity={projection.draft.identity} kind="draft">
                  {pending?.gateId === 'identity_draft_submission_gate' && session && (
                    <button disabled={busy} onClick={() => void command('submit_identity_review', {
                      profileId: projection.profile.id,
                      sessionId: session.id,
                      graphRunId: session.graphRunId,
                      draftId: projection.draft!.id,
                      reviewTaskId: pending.id,
                    })}>
                      Enviar a revisión humana
                    </button>
                  )}
                </IdentityCard>
              )}

              {pending?.gateId === 'identity_approval_gate' && session && projection.draft && (
                <section className="review-card" aria-labelledby="review-heading">
                  <p className="artifact-label review">Tarea de revisión durable</p>
                  <h3 id="review-heading">Decisión humana requerida</h3>
                  <p>Cada acción registra una decisión de revisión durable y reanuda el flujo exactamente una vez.</p>
                  <label htmlFor="review-notes">Notas del revisor</label>
                  <textarea id="review-notes" rows={4} maxLength={4000} value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} />
                  <div className="button-row">
                    <button disabled={busy} onClick={() => void resolveReview('approve')}>Aprobar identidad</button>
                    <button className="button-secondary" disabled={busy} onClick={() => void resolveReview('request_revision')}>Solicitar revisión</button>
                    <button className="button-danger" disabled={busy} onClick={() => void resolveReview('reject')}>Rechazar</button>
                    <button className="button-secondary" disabled={busy} onClick={() => void resolveReview('cancel')}>Cancelar tarea</button>
                  </div>
                </section>
              )}

              {projection.approvedIdentity && (
                <IdentityCard
                  title={`Identidad aprobada · versión ${projection.approvedIdentity.version}`}
                  identity={projection.approvedIdentity.identity}
                  kind="approved"
                >
                  <p className="provenance">Aprobación humana registrada de forma durable · {formatDate(projection.approvedIdentity.approval.approvedAt)}</p>
                  <p className="future-note">Perfil elegible. El espacio editorial corresponde a una fase futura y no está disponible aquí.</p>
                </IdentityCard>
              )}

              {state.versions.length > 0 && (
                <section className="version-card">
                  <h3>Historial inmutable</h3>
                  <ul>{state.versions.map((version) => <li key={version.id}>Versión {version.version} · {version.lifecycle} · {formatDate(version.createdAt)}</li>)}</ul>
                </section>
              )}

              <details className="diagnostic-card">
                <summary>Diagnóstico local</summary>
                <dl>
                  <div><dt>Perfil</dt><dd><code>{projection.profile.id}</code></dd></div>
                  {projection.session && <div><dt>Sesión</dt><dd><code>{projection.session.id}</code></dd></div>}
                  {projection.graph && <div><dt>Ejecución</dt><dd><code>{projection.graph.graphRunId}</code></dd></div>}
                </dl>
              </details>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function LoadingWorkspace() {
  return (
    <section className="empty-workspace" role="status" aria-live="polite">
      <p className="eyebrow">Preparando Alpha 0.1</p>
      <h2>Verificando PostgreSQL y progreso guardado…</h2>
      <p>La aplicación no mostrará una sesión hasta confirmar la persistencia durable.</p>
    </section>
  );
}

function EmptyWorkspace() {
  return (
    <section className="empty-workspace">
      <p className="eyebrow">Entrada</p>
      <h2>Crea tu primer perfil</h2>
      <p>El perfil es un contenedor aislado. Nada se considera identidad aprobada hasta completar la entrevista y la revisión humana.</p>
    </section>
  );
}

function EvidenceWorkspace({ projection }: { projection: CurrentInterviewProjection }) {
  if (!projection.hypotheses.length && !projection.gaps.length && !projection.contradictions.length) return null;
  return (
    <section className="evidence-grid" aria-label="Evidencia y análisis provisional">
      <article>
        <p className="artifact-label hypothesis">Hipótesis del sistema</p>
        <h3>Lecturas provisionales</h3>
        {projection.hypotheses.length ? <ul>{projection.hypotheses.map((item) => (
          <li key={item.id}><strong>{humanize(item.dimension)}</strong><span>{item.statement}</span><small>Confianza {Math.round(item.confidence * 100)}% · {item.supportingEvidenceIds.length} apoyos</small></li>
        ))}</ul> : <p>Sin hipótesis todavía.</p>}
      </article>
      <article>
        <p className="artifact-label unresolved">Pendiente</p>
        <h3>Supuestos y brechas</h3>
        {projection.gaps.length ? <ul>{projection.gaps.map((item) => (
          <li key={item.id}><strong>{humanize(item.dimension)}</strong><span>{item.description}</span><small>{humanize(item.clarificationStatus)}</small></li>
        ))}</ul> : <p>Sin brechas detectadas.</p>}
      </article>
      <article>
        <p className="artifact-label contradiction">Contradicción</p>
        <h3>Tensiones por aclarar</h3>
        {projection.contradictions.length ? <ul>{projection.contradictions.map((item) => (
          <li key={item.id}><strong>{humanize(item.dimension)}</strong><span>{item.description}</span><small>{item.evidenceIds.length} evidencias · {humanize(item.clarificationStatus)}</small></li>
        ))}</ul> : <p>Sin contradicciones detectadas.</p>}
      </article>
    </section>
  );
}

function IdentityCard({
  title,
  identity,
  kind,
  children,
}: {
  title: string;
  identity: IdentityPackage;
  kind: 'draft' | 'approved';
  children?: React.ReactNode;
}) {
  return (
    <section className={`identity-card identity-${kind}`}>
      <p className={`artifact-label ${kind}`}>{kind === 'draft' ? 'Borrador · no aprobado' : 'Hecho de identidad aprobado'}</p>
      <h3>{title}</h3>
      <div className="identity-fields">
        {IDENTITY_FIELDS.map(({ key, label }) => {
          const field = identity[key];
          if (!isIdentityField(field)) return null;
          return <IdentityFieldView key={key} label={label} field={field} />;
        })}
      </div>
      {identity.unresolvedAssumptions.length > 0 && (
        <div className="unresolved-box"><strong>Supuestos sin resolver</strong><ul>{identity.unresolvedAssumptions.map((item) => <li key={item}>{item}</li>)}</ul></div>
      )}
      {children && <div className="identity-actions">{children}</div>}
    </section>
  );
}

function IdentityFieldView({ label, field }: { label: string; field: IdentityField<string | string[]> }) {
  const value = Array.isArray(field.value) ? field.value.join(' · ') : field.value;
  return (
    <article className="identity-field">
      <div><h4>{label}</h4><span className={`field-status ${field.status}`}>{humanize(field.status)}</span></div>
      <p>{value ?? field.unresolvedReason ?? 'Sin evidencia suficiente'}</p>
      <small>Confianza {Math.round(field.confidence * 100)}% · {field.evidenceIds.length} referencias</small>
    </article>
  );
}

function isIdentityField(value: unknown): value is IdentityField<string | string[]> {
  return typeof value === 'object' && value !== null && 'status' in value && 'evidenceIds' in value;
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    anamnesis_required: 'Anamnesis requerida',
    anamnesis_in_progress: 'Anamnesis en curso',
    identity_review: 'Revisión de identidad',
    eligible: 'Identidad aprobada',
    archived: 'Archivado',
  };
  return labels[status] ?? humanize(status);
}

function successMessage(action: string, payload: Record<string, unknown>): string {
  const messages: Record<string, string> = {
    create_profile: 'Perfil creado y seleccionado.',
    select_profile: 'Contexto de perfil actualizado.',
    start_anamnesis: 'Entrevista iniciada.',
    submit_answer: 'Respuesta preservada; el grafo avanzó.',
    cancel_anamnesis: 'Entrevista cancelada de forma durable.',
    submit_identity_review: 'Borrador enviado a revisión.',
    resolve_identity_review: payload.reviewAction === 'approve'
      ? 'Identidad aprobada y preservada de forma durable. Puedes reiniciar Alpha 0.1 para comprobarla.'
      : 'Decisión de revisión registrada de forma durable.',
  };
  return messages[action] ?? 'Operación completada.';
}

function sessionStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    active: 'en curso',
    draft_ready: 'borrador listo',
    awaiting_identity_review: 'esperando revisión',
    revision_requested: 'revisión solicitada',
    completed: 'completada',
    rejected: 'rechazada',
    cancelled: 'cancelada',
    failed: 'requiere atención',
  };
  return labels[status] ?? humanize(status);
}

function userErrorMessage(code: string): string {
  if (code.includes('DATABASE')) return 'PostgreSQL local no está disponible. Ejecuta el comando de estado y revisa Docker Desktop.';
  if (code.includes('MIGRATION')) return 'La base Alpha no coincide con las migraciones esperadas. Revisa el estado antes de continuar.';
  if (code === 'AUTHENTICATED_ACTOR_REQUIRED') return 'El actor local de Alpha 0.1 no está configurado en el servidor.';
  return 'La solicitud no pudo completarse sin riesgo. Tu progreso anterior permanece guardado.';
}

function persistenceLabel(persistence: BrowserEnvironment['persistence'] | undefined): string {
  if (persistence === 'postgres') return 'PostgreSQL durable';
  if (persistence === 'memory') return 'Memoria temporal';
  return 'en verificación';
}

function humanize(value: string): string {
  const labels: Record<string, string> = {
    profileName: 'nombre del perfil',
    purpose: 'propósito',
    underlyingImpulse: 'impulso de fondo',
    audienceTransformation: 'transformación de audiencia',
    audienceSegments: 'segmentos de audiencia',
    positioning: 'posicionamiento',
    mission: 'misión',
    vision: 'visión',
    values: 'valores',
    voice: 'voz',
    toneBoundaries: 'límites de tono',
    narrativeTerritories: 'territorios narrativos',
    prohibitedThemes: 'temas prohibidos',
    editorialPrinciples: 'principios editoriales',
    sourcePolicy: 'política de fuentes',
    safetyConstraints: 'restricciones de seguridad',
    visualIdentityBrief: 'brief de identidad visual',
    colorGuidance: 'guía de color',
    typographyGuidance: 'guía tipográfica',
    unrequested: 'sin solicitar',
    requested: 'solicitada',
    resolved: 'resuelta',
    deferred: 'diferida',
    supported: 'respaldado',
    inference: 'inferencia',
    unresolved: 'sin resolver',
  };
  return labels[value] ?? value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLocaleLowerCase('es');
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
