import { useEffect, useRef, useState } from 'react';
import type {
  CurrentInterviewProjection,
  EvidenceRecord,
  IdentityField,
  IdentityPackage,
  IdentityVersionRecord,
} from '@/lib/profile-anamnesis';
import type { ReviewAction } from '@/lib/graph-kernel';
import type { IdentityProgressSummary, ProjectedRadialNode } from '@/lib/identity-radial';
import { RadialStatusBadge } from './radial-status';
import styles from './identity-radial.module.css';

interface RadialContextPanelProps {
  node?: ProjectedRadialNode;
  projection: CurrentInterviewProjection;
  versions: readonly IdentityVersionRecord[];
  progress: IdentityProgressSummary;
  busy: boolean;
  onClose(): void;
  onSubmitIdentityReview(): void;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string): Promise<boolean>;
}

export default function RadialContextPanel({
  node,
  projection,
  versions,
  progress,
  busy,
  onClose,
  onSubmitIdentityReview,
  onResolveReview,
}: RadialContextPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  useEffect(() => {
    if (!node) return;
    headingRef.current?.focus();
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [node, onClose]);

  if (!node) {
    return (
      <aside className={`${styles.contextPanel} ${styles.contextPlaceholder}`} aria-label="Panel contextual">
        <span className={styles.contextIndex}>Contexto</span>
        <div className={styles.placeholderOrbit} aria-hidden="true"><span /></div>
        <h2>Selecciona un sector</h2>
        <p>El anillo muestra orientación y estado. Aquí aparecerán significado, evidencia, inferencias, asuntos pendientes e historial.</p>
        <p className={styles.contextBoundary}>Explorar esta superficie no ejecuta nodos ni cambia el estado del grafo.</p>
      </aside>
    );
  }

  return (
    <aside className={styles.contextPanel} role="region" aria-labelledby="radial-context-heading" data-context-node={node.id}>
      <header className={styles.contextHeader}>
        <div>
          <span className={styles.contextIndex}>Detalle contextual</span>
          <h2 id="radial-context-heading" ref={headingRef} tabIndex={-1}>{node.label}</h2>
        </div>
        <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Cerrar detalle contextual">×</button>
      </header>
      {!node.dimension && (
        <div className={styles.contextStatusLine}>
          <RadialStatusBadge status={node.status} />
        </div>
      )}

      {node.dimension && <DimensionDetail node={node} projection={projection} />}
      {node.reviewDetail === 'review-draft' && (
        <ReviewDraftDetail
          projection={projection}
          progress={progress}
          busy={busy}
          notes={reviewNotes}
          onNotesChange={setReviewNotes}
          onSubmitIdentityReview={onSubmitIdentityReview}
          onResolveReview={async (action) => {
            if (await onResolveReview(action, reviewNotes)) setReviewNotes('');
          }}
        />
      )}
      {node.reviewDetail === 'review-issues' && <ReviewIssuesDetail projection={projection} />}
      {node.reviewDetail === 'review-versions' && <VersionHistoryDetail versions={versions} />}
    </aside>
  );
}

function DimensionDetail({ node, projection }: { node: ProjectedRadialNode; projection: CurrentInterviewProjection }) {
  const dimension = node.dimension!;
  const identity = projection.draft?.identity ?? projection.approvedIdentity?.identity;
  const field = identity?.[dimension] as IdentityField<string | string[]> | undefined;
  const evidence = projection.evidence.filter((item) => item.dimensions.includes(dimension));
  const hypotheses = projection.hypotheses.filter((item) => item.dimension === dimension && item.status !== 'rejected');
  const gaps = projection.gaps.filter((item) => item.dimension === dimension && item.clarificationStatus !== 'resolved');
  const contradictions = projection.contradictions.filter((item) => item.dimension === dimension && item.clarificationStatus !== 'resolved');
  const epistemicNature = field
    ? `${basisLabel(field.status)} · ${Math.round(field.confidence * 100)}% confianza`
    : 'Pendiente de evidencia';

  return (
    <div className={styles.contextBody}>
      <section className={styles.identityStateSummary} aria-label="Naturaleza epistémica y estado de gobernanza">
        <div>
          <span>Naturaleza epistémica</span>
          <strong>{epistemicNature}</strong>
        </div>
        <div>
          <span>Estado de gobernanza</span>
          <strong>{governanceLabel(projection)}</strong>
        </div>
      </section>

      <section className={styles.detailLead}>
        <p className={styles.detailLabel}>Conclusión de identidad</p>
        <p className={styles.fieldValue}>{field ? fieldValue(field) : 'Todavía no existe una conclusión estructurada para esta dimensión.'}</p>
        {field && (
          <dl className={styles.microFacts}>
            <div><dt>Naturaleza</dt><dd>{basisLabel(field.status)}</dd></div>
            <div><dt>Confianza</dt><dd>{Math.round(field.confidence * 100)}%</dd></div>
            <div><dt>Referencias</dt><dd>{field.evidenceIds.length}</dd></div>
          </dl>
        )}
      </section>

      {contradictions.length > 0 && (
        <DetailSection title="Contradicciones" count={contradictions.length} tone="danger">
          {contradictions.map((item) => (
            <article key={item.id} className={styles.detailItem}>
              <strong>{item.description}</strong>
              <small>{severityLabel(item.severity)} · {item.evidenceIds.length} evidencias · {clarificationLabel(item.clarificationStatus)}</small>
            </article>
          ))}
        </DetailSection>
      )}

      {gaps.length > 0 && (
        <DetailSection title="Pendientes" count={gaps.length}>
          {gaps.map((item) => (
            <article key={item.id} className={styles.detailItem}>
              <strong>{item.description}</strong>
              <p>{item.suggestedQuestion}</p>
              <small>{severityLabel(item.severity)} · {clarificationLabel(item.clarificationStatus)}</small>
            </article>
          ))}
        </DetailSection>
      )}

      {hypotheses.length > 0 && (
        <DetailSection title="Inferencias del sistema" count={hypotheses.length} tone="inference">
          {hypotheses.map((item) => (
            <article key={item.id} className={styles.detailItem}>
              <strong>{item.statement}</strong>
              <small>Inferencia · confianza {Math.round(item.confidence * 100)}% · {item.supportingEvidenceIds.length} apoyos</small>
            </article>
          ))}
        </DetailSection>
      )}

      <DetailSection title="Evidencia trazable" count={evidence.length} tone="evidence">
        {evidence.length > 0 ? evidence.map((item) => <EvidenceItem key={item.id} evidence={item} projection={projection} />) : (
          <p className={styles.emptyDetail}>No hay extractos trazables disponibles para esta dimensión. La interfaz no fabricará evidencia.</p>
        )}
      </DetailSection>

      {projection.turns.length > 0 && (
        <details className={styles.progressiveDetail}>
          <summary>Consultar historial completo de entrevista ({projection.turns.length})</summary>
          <ol>{projection.turns.map((turn) => <li key={turn.id}><span>Turno {turn.ordinal}</span><p>{turn.answer}</p></li>)}</ol>
        </details>
      )}

      {projection.approvedIdentity && (
        <p className={styles.approvalProvenance}>Aprobado por {projection.approvedIdentity.approval.reviewerRole} el {formatDate(projection.approvedIdentity.approval.approvedAt)} mediante ReviewTask.</p>
      )}
    </div>
  );
}

function EvidenceItem({ evidence, projection }: { evidence: EvidenceRecord; projection: CurrentInterviewProjection }) {
  const turn = projection.turns.find((item) => item.id === evidence.interviewTurnId);
  const isUser = evidence.kind === 'user_statement';
  return (
    <article className={`${styles.evidenceItem} ${isUser ? styles.userEvidence : styles.systemEvidence}`}>
      <span>{isUser ? 'Declaración explícita' : evidence.kind === 'reviewer_decision' ? 'Decisión humana' : 'Interpretación del sistema'}</span>
      <blockquote>“{evidence.excerpt}”</blockquote>
      <small>{relationshipLabel(evidence.relationship)}{turn ? ` · turno ${turn.ordinal}` : ''}</small>
      {turn && <details><summary>Ver respuesta original</summary><p>{turn.answer}</p></details>}
    </article>
  );
}

function ReviewDraftDetail({
  projection,
  progress,
  busy,
  notes,
  onNotesChange,
  onSubmitIdentityReview,
  onResolveReview,
}: {
  projection: CurrentInterviewProjection;
  progress: IdentityProgressSummary;
  busy: boolean;
  notes: string;
  onNotesChange(value: string): void;
  onSubmitIdentityReview(): void;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel'): void;
}) {
  const pending = projection.pendingReview;
  const identity = projection.draft?.identity ?? projection.approvedIdentity?.identity;
  return (
    <div className={styles.contextBody}>
      <p className={styles.contextBoundary}>La ReviewTask y el Graph Kernel siguen siendo la única vía de aprobación. Esta pantalla solo presenta comandos legales.</p>
      <dl className={styles.reviewFacts}>
        <div><dt>Versión de borrador</dt><dd>{projection.draft ? `Revisión ${projection.draft.revision}` : 'Sin borrador activo'}</dd></div>
        <div><dt>Tarea durable</dt><dd>{pending ? `Pendiente · ${pending.gateId}` : 'Sin tarea pendiente'}</dd></div>
        <div><dt>Dimensiones con base</dt><dd>{progress.covered} de {progress.total}</dd></div>
        <div><dt>Contradicciones</dt><dd>{progress.contradictions}</dd></div>
      </dl>

      {identity && (
        <details className={styles.progressiveDetail} open>
          <summary>Inspeccionar borrador por dimensión</summary>
          <div className={styles.draftFieldList}>
            {identityEntries(identity).map(([key, field]) => (
              <article key={key}>
                <div><strong>{humanizeDimension(key)}</strong><span>{basisLabel(field.status)}</span></div>
                <p>{fieldValue(field)}</p>
              </article>
            ))}
          </div>
        </details>
      )}

      {pending?.gateId === 'identity_draft_submission_gate' && projection.draft && (
        <button type="button" disabled={busy} onClick={onSubmitIdentityReview}>Enviar a revisión humana</button>
      )}

      {pending?.gateId === 'identity_approval_gate' && (
        <section className={styles.reviewGate} aria-labelledby="review-gate-title">
          <span>◆ Revisión humana requerida</span>
          <h3 id="review-gate-title">Decisión sobre el borrador actual</h3>
          <label htmlFor="radial-review-notes">Notas del revisor</label>
          <textarea id="radial-review-notes" rows={4} maxLength={4000} value={notes} onChange={(event) => onNotesChange(event.target.value)} />
          <div className={styles.reviewActions}>
            {allows(pending.availableActions, 'approve') && <button type="button" disabled={busy} onClick={() => onResolveReview('approve')}>Aprobar identidad</button>}
            {allows(pending.availableActions, 'request_revision') && <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => onResolveReview('request_revision')}>Solicitar revisión</button>}
            {allows(pending.availableActions, 'reject') && <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => onResolveReview('reject')}>Rechazar</button>}
            {allows(pending.availableActions, 'cancel') && <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => onResolveReview('cancel')}>Cancelar tarea</button>}
          </div>
        </section>
      )}

      {projection.approvedIdentity && (
        <section className={styles.approvedCallout}>
          <RadialStatusBadge status="approved" />
          <strong>Identidad versión {projection.approvedIdentity.version}</strong>
          <p>Aprobada el {formatDate(projection.approvedIdentity.approval.approvedAt)}. Sus campos siguen indicando qué fue evidencia, inferencia o quedó pendiente.</p>
        </section>
      )}
    </div>
  );
}

function ReviewIssuesDetail({ projection }: { projection: CurrentInterviewProjection }) {
  const identity = projection.draft?.identity ?? projection.approvedIdentity?.identity;
  const unresolvedFields = identity ? identityEntries(identity).filter(([, field]) => field.status === 'unresolved') : [];
  return (
    <div className={styles.contextBody}>
      <p className={styles.contextBoundary}>Los pendientes y contradicciones permanecen abiertos hasta que el flujo de dominio los resuelva. Navegar aquí no los modifica.</p>
      <DetailSection title="Contradicciones activas" count={projection.contradictions.filter((item) => item.clarificationStatus !== 'resolved').length} tone="danger">
        {projection.contradictions.filter((item) => item.clarificationStatus !== 'resolved').map((item) => (
          <article key={item.id} className={styles.detailItem}><strong>{humanizeDimension(item.dimension)}</strong><p>{item.description}</p><small>{item.evidenceIds.length} evidencias · {clarificationLabel(item.clarificationStatus)}</small></article>
        ))}
      </DetailSection>
      <DetailSection title="Brechas activas" count={projection.gaps.filter((item) => item.clarificationStatus !== 'resolved').length}>
        {projection.gaps.filter((item) => item.clarificationStatus !== 'resolved').map((item) => (
          <article key={item.id} className={styles.detailItem}><strong>{humanizeDimension(item.dimension)}</strong><p>{item.description}</p><small>{severityLabel(item.severity)} · {clarificationLabel(item.clarificationStatus)}</small></article>
        ))}
      </DetailSection>
      <DetailSection title="Dimensiones no resueltas" count={unresolvedFields.length}>
        {unresolvedFields.map(([key, field]) => (
          <article key={key} className={styles.detailItem}><strong>{humanizeDimension(key)}</strong><p>{field.unresolvedReason ?? 'Sin evidencia suficiente.'}</p></article>
        ))}
      </DetailSection>
      {projection.draft?.identity.unresolvedAssumptions.length ? (
        <DetailSection title="Supuestos declarados" count={projection.draft.identity.unresolvedAssumptions.length} tone="inference">
          {projection.draft.identity.unresolvedAssumptions.map((item) => <p key={item} className={styles.detailItem}>{item}</p>)}
        </DetailSection>
      ) : null}
    </div>
  );
}

function VersionHistoryDetail({ versions }: { versions: readonly IdentityVersionRecord[] }) {
  return (
    <div className={styles.contextBody}>
      <p className={styles.contextBoundary}>Las versiones aprobadas son inmutables. Una revisión posterior puede supersederlas, nunca sobrescribirlas.</p>
      {versions.length === 0 ? <p className={styles.emptyDetail}>Todavía no existe una versión aprobada.</p> : (
        <ol className={styles.versionTimeline}>
          {versions.map((version) => (
            <li key={version.id}>
              <div><span>Versión {version.version}</span><RadialStatusBadge status="approved" compact /></div>
              <strong>{version.lifecycle === 'active' ? 'Versión activa' : 'Versión supersedida'}</strong>
              <small>{formatDate(version.createdAt)} · {version.approval.reviewerRole}</small>
              <details><summary>Ver procedencia</summary><dl><div><dt>ReviewTask</dt><dd>{version.approval.reviewTaskId}</dd></div><div><dt>Grafo</dt><dd>{version.sourceGraphVersion}</dd></div><div><dt>Hash</dt><dd>{version.identityHash}</dd></div></dl></details>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function DetailSection({ title, count, tone, children }: { title: string; count: number; tone?: 'danger' | 'inference' | 'evidence'; children: React.ReactNode }) {
  return (
    <section className={`${styles.detailSection} ${tone ? styles[`detail_${tone}`] : ''}`}>
      <header><h3>{title}</h3><span>{count}</span></header>
      {count > 0 ? children : <p className={styles.emptyDetail}>No hay elementos en este estado.</p>}
    </section>
  );
}

function identityEntries(identity: IdentityPackage): Array<[string, IdentityField<string | string[]>]> {
  return Object.entries(identity)
    .filter((entry): entry is [string, IdentityField<string | string[]>] => typeof entry[1] === 'object' && entry[1] !== null && 'status' in entry[1]);
}

function fieldValue(field: IdentityField<string | string[]>): string {
  if (Array.isArray(field.value)) return field.value.length ? field.value.join(' · ') : field.unresolvedReason ?? 'Sin evidencia suficiente.';
  return field.value ?? field.unresolvedReason ?? 'Sin evidencia suficiente.';
}

function allows(actions: ReviewAction[], action: ReviewAction): boolean { return actions.includes(action); }
function basisLabel(status: string): string { return status === 'supported' ? 'Evidencia suficiente' : status === 'inference' ? 'Inferencia del sistema' : 'Pendiente'; }
function governanceLabel(projection: CurrentInterviewProjection): string {
  if (projection.approvedIdentity) return 'Aprobado por revisión humana';
  if (projection.pendingReview?.gateId === 'identity_approval_gate') return 'Revisión humana requerida';
  return 'Sin aprobación humana';
}
function severityLabel(value: string): string { return value === 'blocking' ? 'Bloqueante' : 'No bloqueante'; }
function clarificationLabel(value: string): string { return ({ unrequested: 'sin solicitar', requested: 'aclaración solicitada', resolved: 'resuelta', deferred: 'diferida' } as Record<string, string>)[value] ?? value; }
function relationshipLabel(value: string): string { return ({ supports: 'Apoya la conclusión', contradicts: 'Contradice la conclusión', context: 'Aporta contexto' } as Record<string, string>)[value] ?? value; }
function formatDate(value: string): string { return new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
function humanizeDimension(value: string): string {
  const labels: Record<string, string> = {
    profileName: 'Nombre del perfil', purpose: 'Propósito', underlyingImpulse: 'Impulso de fondo', audienceTransformation: 'Transformación prometida',
    audienceSegments: 'Segmentos de audiencia', positioning: 'Posicionamiento', mission: 'Misión', vision: 'Visión', values: 'Valores', voice: 'Voz',
    toneBoundaries: 'Límites de tono', narrativeTerritories: 'Territorios narrativos', prohibitedThemes: 'Temas prohibidos', editorialPrinciples: 'Principios editoriales',
    sourcePolicy: 'Política de fuentes', safetyConstraints: 'Restricciones de seguridad', visualIdentityBrief: 'Brief visual', colorGuidance: 'Guía de color', typographyGuidance: 'Guía tipográfica',
  };
  return labels[value] ?? value;
}
