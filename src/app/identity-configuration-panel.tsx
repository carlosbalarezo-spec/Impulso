'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  IDENTITY_DIMENSIONS,
  type CurrentInterviewProjection,
  type IdentityDimension,
  type IdentityField,
  type IdentityPackage,
  type IdentityVersionRecord,
} from '@/lib/profile-anamnesis/types';
import styles from './profile-shell.module.css';

interface IdentityConfigurationPanelProps {
  projection: CurrentInterviewProjection;
  versions: readonly IdentityVersionRecord[];
  busy: boolean;
  liveProviderValidation: boolean;
  onStart(providerDataConsent: boolean): Promise<boolean>;
  onSubmitAnswer(answer: string): Promise<boolean>;
  onCancelInterview(): Promise<boolean>;
  onSubmitIdentityReview(): Promise<boolean>;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string): Promise<boolean>;
}

const GROUPS: Array<{ title: string; description: string; dimensions: IdentityDimension[] }> = [
  { title: 'Propósito y posicionamiento', description: 'Por qué existe el perfil y qué lugar busca ocupar.', dimensions: ['profileName', 'purpose', 'underlyingImpulse', 'positioning', 'mission', 'vision'] },
  { title: 'Audiencia', description: 'A quién sirve y qué transformación busca facilitar.', dimensions: ['audienceTransformation', 'audienceSegments'] },
  { title: 'Voz y territorio editorial', description: 'Cómo habla, qué sostiene y qué evita.', dimensions: ['values', 'voice', 'toneBoundaries', 'narrativeTerritories', 'prohibitedThemes', 'editorialPrinciples'] },
  { title: 'Evidencia y seguridad', description: 'Reglas de fuentes y límites responsables.', dimensions: ['sourcePolicy', 'safetyConstraints'] },
  { title: 'Identidad visual', description: 'Guía visual de configuración, no navegación del producto.', dimensions: ['visualIdentityBrief', 'colorGuidance', 'typographyGuidance'] },
];

const LABELS: Record<IdentityDimension, string> = {
  profileName: 'Nombre del perfil', purpose: 'Propósito', underlyingImpulse: 'Impulso de fondo', audienceTransformation: 'Transformación de audiencia', audienceSegments: 'Segmentos de audiencia', positioning: 'Posicionamiento', mission: 'Misión', vision: 'Visión', values: 'Valores', voice: 'Voz', toneBoundaries: 'Límites de tono', narrativeTerritories: 'Territorios narrativos', prohibitedThemes: 'Temas prohibidos', editorialPrinciples: 'Principios editoriales', sourcePolicy: 'Política de fuentes', safetyConstraints: 'Límites de seguridad', visualIdentityBrief: 'Brief visual', colorGuidance: 'Guía de color', typographyGuidance: 'Guía tipográfica',
};

export default function IdentityConfigurationPanel({
  projection,
  versions,
  busy,
  liveProviderValidation,
  onStart,
  onSubmitAnswer,
  onCancelInterview,
  onSubmitIdentityReview,
  onResolveReview,
}: IdentityConfigurationPanelProps) {
  const identity = projection.draft?.identity ?? projection.approvedIdentity?.identity;
  const counts = useMemo(() => identityCounts(identity), [identity]);

  return <div className={styles.identityConfiguration}>
    <header className={styles.identityIntro}>
      <div><p className={styles.eyebrow}>Configuración ocasional</p><h2>Identidad y configuración</h2><p>Define el marco del Profile una vez. La operación cotidiana ocurre en Hoy, Candidatos, Guiones y Producción.</p></div>
      {projection.approvedIdentity && <a className={styles.editorialLink} href={`/editorial?profileId=${encodeURIComponent(projection.profile.id)}`}>Volver al trabajo editorial</a>}
    </header>

    <section className={styles.identityMetrics} aria-label="Estado de identidad">
      <div><span>Estado</span><strong>{projection.approvedIdentity ? `Aprobada · v${projection.approvedIdentity.version}` : statusLabel(projection.profile.status)}</strong></div>
      <div><span>Dimensiones desarrolladas</span><strong>{counts.developed} / {IDENTITY_DIMENSIONS.length}</strong></div>
      <div><span>Con evidencia</span><strong>{counts.supported}</strong></div>
      <div><span>Pendientes</span><strong>{counts.unresolved}</strong></div>
      <div><span>Contradicciones activas</span><strong>{projection.contradictions.filter((item) => item.clarificationStatus !== 'resolved').length}</strong></div>
    </section>

    <AnamnesisAction projection={projection} busy={busy} liveProviderValidation={liveProviderValidation} onStart={onStart} onSubmitAnswer={onSubmitAnswer} onCancel={onCancelInterview} />
    <IdentityReview projection={projection} busy={busy} onSubmitIdentityReview={onSubmitIdentityReview} onResolveReview={onResolveReview} />

    {identity && <section className={styles.identityGroups} aria-labelledby="identity-package-heading">
      <div className={styles.sectionHeading}><p className={styles.eyebrow}>{projection.draft ? `Borrador r${projection.draft.revision}` : 'Versión activa'}</p><h2 id="identity-package-heading">Marco de identidad</h2><p>Las declaraciones, inferencias y pendientes se muestran por separado.</p></div>
      {GROUPS.map((group) => <article key={group.title} className={styles.identityGroup}><div><h3>{group.title}</h3><p>{group.description}</p></div><dl>{group.dimensions.map((dimension) => <IdentityRow key={dimension} label={LABELS[dimension]} field={identity[dimension]} />)}</dl></article>)}
    </section>}

    <section className={styles.identityHistory} aria-labelledby="identity-history-heading">
      <div className={styles.sectionHeading}><p className={styles.eyebrow}>Historial inmutable</p><h2 id="identity-history-heading">Versiones aprobadas</h2></div>
      {!versions.length ? <p>Aún no existe una IdentityVersion aprobada.</p> : <ol>{versions.map((version) => <li key={version.id}><div><strong>Versión {version.version}</strong><span>{version.lifecycle === 'active' ? 'Activa' : 'Sustituida'}</span></div><small>Aprobada {new Date(version.approval.approvedAt).toLocaleString('es-PE')} · ReviewTask {shortId(version.approval.reviewTaskId)}</small></li>)}</ol>}
    </section>
  </div>;
}

function AnamnesisAction({ projection, busy, liveProviderValidation, onStart, onSubmitAnswer, onCancel }: {
  projection: CurrentInterviewProjection;
  busy: boolean;
  liveProviderValidation: boolean;
  onStart(providerDataConsent: boolean): Promise<boolean>;
  onSubmitAnswer(answer: string): Promise<boolean>;
  onCancel(): Promise<boolean>;
}) {
  const [answer, setAnswer] = useState('');
  const [providerDataConsent, setProviderDataConsent] = useState(false);
  const pending = projection.pendingReview;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSubmitAnswer(answer)) setAnswer('');
  }

  if (!projection.session && !projection.approvedIdentity) return <section className={styles.nextAction}><div><p className={styles.eyebrow}>Configuración inicial</p><h2>Construir identidad con evidencia</h2><p>La entrevista separa declaraciones, inferencias y pendientes antes de habilitar el trabajo editorial.</p></div><div>{liveProviderValidation && <label className={styles.consent}><input type="checkbox" checked={providerDataConsent} onChange={(event) => setProviderDataConsent(event.target.checked)} /> Autorizo el envío del contexto mínimo al modelo real configurado.</label>}<button type="button" disabled={busy || (liveProviderValidation && !providerDataConsent)} onClick={() => { void onStart(providerDataConsent); }}>Comenzar configuración</button></div></section>;

  if (projection.pendingQuestion && projection.session && pending?.gateId === 'interview_answer_gate') return <section className={styles.nextAction} id="current-interview"><div><p className={styles.eyebrow}>Turno {projection.pendingQuestion.ordinal} de hasta {projection.session.maxTurns}</p><h2>{projection.pendingQuestion.text}</h2><p>{projection.pendingQuestion.rationale}</p></div><form onSubmit={submit}><label htmlFor="identity-interview-answer">Tu respuesta</label><textarea id="identity-interview-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} minLength={1} maxLength={8000} rows={5} required /><div><button type="submit" disabled={busy || !answer.trim()}>Guardar y continuar</button><button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => { void onCancel(); }}>Cancelar entrevista</button></div></form></section>;

  return null;
}

function IdentityReview({ projection, busy, onSubmitIdentityReview, onResolveReview }: {
  projection: CurrentInterviewProjection;
  busy: boolean;
  onSubmitIdentityReview(): Promise<boolean>;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string): Promise<boolean>;
}) {
  const [notes, setNotes] = useState('');
  const pending = projection.pendingReview;
  if (!pending || pending.gateId === 'interview_answer_gate') return null;
  if (pending.gateId === 'identity_draft_submission_gate') return <section className={styles.reviewSurface}><div><p className={styles.eyebrow}>Puerta humana</p><h2>Enviar el borrador a revisión</h2><p>Comprueba los campos, pendientes y evidencia antes de crear la ReviewTask de aprobación.</p></div><button type="button" disabled={busy || !projection.draft} onClick={() => { void onSubmitIdentityReview(); }}>Enviar a revisión</button></section>;
  if (pending.gateId !== 'identity_approval_gate') return null;
  return <section className={styles.reviewSurface}><div><p className={styles.eyebrow}>ReviewTask · {shortId(pending.id)}</p><h2>Decisión de identidad</h2><p>La aprobación activa una versión inmutable. Una revisión excepcional futura requiere evidencia analítica y otra decisión humana.</p></div><label>Notas de revisión<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} /></label><div className={styles.reviewButtons}>{pending.availableActions.filter((action): action is 'approve' | 'reject' | 'request_revision' | 'cancel' => ['approve', 'reject', 'request_revision', 'cancel'].includes(action)).map((action) => <button key={action} type="button" disabled={busy || (action === 'request_revision' && !notes.trim())} data-action={action} onClick={() => { void onResolveReview(action, notes); }}>{reviewLabel(action)}</button>)}</div></section>;
}

function IdentityRow({ label, field }: { label: string; field: IdentityField<unknown> }) {
  return <div className={styles.identityRow}><dt>{label}<span data-status={field.status}>{field.status === 'supported' ? 'Evidencia' : field.status === 'inference' ? 'Inferencia' : 'Pendiente'}</span></dt><dd>{formatValue(field.value) ?? field.unresolvedReason ?? 'Sin definición.'}<small>{Math.round(field.confidence * 100)}% confianza · {field.evidenceIds.length} referencias</small></dd></div>;
}

function identityCounts(identity?: IdentityPackage) {
  if (!identity) return { developed: 0, supported: 0, unresolved: IDENTITY_DIMENSIONS.length };
  const fields = IDENTITY_DIMENSIONS.map((dimension) => identity[dimension]);
  return { developed: fields.filter((field) => field.status !== 'unresolved').length, supported: fields.filter((field) => field.status === 'supported').length, unresolved: fields.filter((field) => field.status === 'unresolved').length };
}

function formatValue(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.map(String).join(' · ') || undefined;
  if (typeof value === 'string' && value.trim()) return value;
  return undefined;
}

function statusLabel(status: string) { return ({ anamnesis_required: 'Configuración requerida', anamnesis_in_progress: 'Configuración en curso', identity_review: 'Revisión requerida', eligible: 'Elegible', archived: 'Archivado' } as Record<string, string>)[status] ?? status; }
function reviewLabel(action: string) { return ({ approve: 'Aprobar identidad', reject: 'Rechazar', request_revision: 'Solicitar revisión', cancel: 'Cancelar' } as Record<string, string>)[action] ?? action; }
function shortId(value: string) { return value.length > 18 ? `${value.slice(0, 9)}…${value.slice(-5)}` : value; }
