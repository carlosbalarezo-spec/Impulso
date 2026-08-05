'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  CurrentInterviewProjection,
  IdentityField,
  IdentityPackage,
  IdentityVersionRecord,
  ProfileSummaryProjection,
} from '@/lib/profile-anamnesis';

interface UiState {
  ok: true;
  profiles: ProfileSummaryProjection[];
  projection?: CurrentInterviewProjection;
  versions: IdentityVersionRecord[];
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
  const [state, setState] = useState<UiState>({ ok: true, profiles: [], versions: [] });
  const [profileName, setProfileName] = useState('');
  const [answer, setAnswer] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string }>();
  const commandCounter = useRef(0);
  const commandNamespace = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    let active = true;
    void fetch('/api/profile-anamnesis', { cache: 'no-store' })
      .then((response) => response.json() as Promise<ApiResult>)
      .then((result) => {
        if (!active) return;
        if (result.ok) setState(result);
        else setMessage({ kind: 'error', text: `${result.error.message} (${result.error.code})` });
      })
      .catch(() => {
        if (active) setMessage({ kind: 'error', text: 'No se pudo conectar con el servicio de Anamnesis.' });
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => { active = false; };
  }, []);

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
      if (accepted) setMessage({ kind: 'success', text: successMessage(action) });
      return accepted;
    } catch {
      setMessage({ kind: 'error', text: 'La operación no pudo completarse.' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function receive(response: Response): Promise<boolean> {
    const result = await response.json() as ApiResult;
    if (!result.ok) {
      setMessage({ kind: 'error', text: `${result.error.message} (${result.error.code})` });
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
        <div className="environment-note" aria-label="Entorno de demostración">
          <span aria-hidden="true" />
          Vista local · autenticación diferida
        </div>
      </header>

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
          <p className="rail-note">Cambiar de perfil vuelve a consultar todo el contexto bajo su tenant y profileId.</p>
        </aside>

        <section id="workspace" className="workspace" aria-busy={busy}>
          <div className="sr-status" role="status" aria-live="polite">
            {busy ? 'Procesando…' : message?.kind === 'success' ? message.text : ''}
          </div>
          {message && <div className={`notice ${message.kind}`} role={message.kind === 'error' ? 'alert' : undefined}>{message.text}</div>}
          {!projection ? (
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
                  {projection.graph && <small>Graph run · {projection.graph.status}</small>}
                </div>
              </section>

              <section className="progress-card" aria-labelledby="progress-heading">
                <div>
                  <p className="eyebrow">Progreso adaptativo</p>
                  <h3 id="progress-heading">Cobertura de identidad</h3>
                </div>
                <strong>{projection.progress.coveredDimensions} / {projection.progress.totalDimensions}</strong>
                <progress
                  aria-label="Dimensiones de identidad con evidencia"
                  max={projection.progress.totalDimensions}
                  value={projection.progress.coveredDimensions}
                />
                <p>No es un cuestionario fijo: la siguiente pregunta depende de evidencia, brechas y contradicciones.</p>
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
                <section className="primary-card question-card" aria-labelledby="question-heading">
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
                  <p>La identidad no se activa desde la interfaz. Esta acción resuelve la ReviewTask y reanuda el grafo exactamente una vez.</p>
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
                  <p className="provenance">Aprobada por {projection.approvedIdentity.approval.reviewerId} ({projection.approvedIdentity.approval.reviewerRole}) · {formatDate(projection.approvedIdentity.approval.approvedAt)}</p>
                  <p className="future-note">Perfil elegible. El espacio editorial corresponde a una fase futura y no está disponible aquí.</p>
                </IdentityCard>
              )}

              {state.versions.length > 0 && (
                <section className="version-card">
                  <h3>Historial inmutable</h3>
                  <ul>{state.versions.map((version) => <li key={version.id}>Versión {version.version} · {version.lifecycle} · {formatDate(version.createdAt)}</li>)}</ul>
                </section>
              )}
            </>
          )}
        </section>
      </div>
    </main>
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

function successMessage(action: string): string {
  const messages: Record<string, string> = {
    create_profile: 'Perfil creado y seleccionado.',
    select_profile: 'Contexto de perfil actualizado.',
    start_anamnesis: 'Entrevista iniciada.',
    submit_answer: 'Respuesta preservada; el grafo avanzó.',
    cancel_anamnesis: 'Entrevista cancelada de forma durable.',
    submit_identity_review: 'Borrador enviado a revisión.',
    resolve_identity_review: 'Decisión de revisión registrada.',
  };
  return messages[action] ?? 'Operación completada.';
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
