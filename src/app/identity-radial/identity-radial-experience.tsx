'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { CurrentInterviewProjection, IdentityVersionRecord } from '@/lib/profile-anamnesis';
import {
  ROOT_RADIAL_NAVIGATION,
  findProjectedNode,
  parseRadialLocation,
  projectIdentityRadial,
  radialBreadcrumb,
  resolveCurrentRing,
  selectRadialNode,
  serializeRadialLocation,
  type RadialNavigationState,
} from '@/lib/identity-radial';
import ModelStatusChip from './model-status-chip';
import RadialContextPanel from './radial-context-panel';
import RadialRingNavigator from './radial-ring-navigator';
import { RadialStatusLegend } from './radial-status';
import styles from './identity-radial.module.css';

interface IdentityRadialExperienceProps {
  projection: CurrentInterviewProjection;
  versions: readonly IdentityVersionRecord[];
  busy: boolean;
  onStart(): Promise<boolean>;
  onSubmitAnswer(answer: string): Promise<boolean>;
  onCancelInterview(): Promise<boolean>;
  onSubmitIdentityReview(): Promise<boolean>;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string): Promise<boolean>;
}

export default function IdentityRadialExperience({
  projection,
  versions,
  busy,
  onStart,
  onSubmitAnswer,
  onCancelInterview,
  onSubmitIdentityReview,
  onResolveReview,
}: IdentityRadialExperienceProps) {
  const radial = useMemo(() => projectIdentityRadial({ projection, versions }), [projection, versions]);
  const [navigation, setNavigation] = useState<RadialNavigationState>(ROOT_RADIAL_NAVIGATION);
  const [answer, setAnswer] = useState('');
  const lastTrigger = useRef<HTMLButtonElement | undefined>(undefined);
  const profileId = projection.profile.id;
  const previousProfileId = useRef(profileId);
  const currentRing = resolveCurrentRing(radial.root, navigation.ringPath);
  const inspectedNode = navigation.inspectedNodeId ? findProjectedNode(radial.root, navigation.inspectedNodeId) : undefined;
  const breadcrumbs = radialBreadcrumb(radial.root, navigation);

  const applyLocation = useCallback((next: RadialNavigationState, mode: 'push' | 'replace' = 'push') => {
    setNavigation(next);
    const nextUrl = `${window.location.pathname}${serializeRadialLocation(next, window.location.search)}${window.location.hash}`;
    window.history[mode === 'push' ? 'pushState' : 'replaceState']({ impulsoRadial: true }, '', nextUrl);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNavigation(parseRadialLocation(radial.root, window.location.search));
    }, 0);
    const onPopState = () => setNavigation(parseRadialLocation(radial.root, window.location.search));
    window.addEventListener('popstate', onPopState);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', onPopState);
    };
  }, [radial.root]);

  useEffect(() => {
    if (previousProfileId.current === profileId) return;
    previousProfileId.current = profileId;
    applyLocation(ROOT_RADIAL_NAVIGATION, 'replace');
  }, [applyLocation, profileId]);

  function selectNode(nodeId: string, trigger: HTMLButtonElement) {
    lastTrigger.current = trigger;
    const effect = selectRadialNode(radial.root, navigation, nodeId);
    applyLocation(effect.state);
  }

  const closeContext = useCallback(() => {
    if (!navigation.inspectedNodeId) return;
    if (window.history.state?.impulsoRadial) window.history.back();
    else applyLocation({ ringPath: [...navigation.ringPath] }, 'replace');
    window.setTimeout(() => lastTrigger.current?.focus(), 0);
  }, [applyLocation, navigation]);

  function goBack() {
    if (window.history.state?.impulsoRadial) window.history.back();
    else applyLocation({ ringPath: navigation.ringPath.slice(0, -1) }, 'replace');
  }

  function goToBreadcrumb(path: string[]) {
    applyLocation({ ringPath: path });
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSubmitAnswer(answer)) setAnswer('');
  }

  return (
    <div className={styles.identityExperience}>
      <div className={styles.experienceTopline}>
        <nav className={styles.breadcrumb} aria-label="Profundidad de identidad">
          {navigation.ringPath.length > 0 && <button type="button" className={styles.backButton} onClick={goBack} aria-label="Volver al anillo anterior">←</button>}
          <ol>
            {breadcrumbs.map((item, index) => (
              <li key={`${item.id}-${index}`}>
                {item.current ? <span aria-current="page">{item.label}</span> : <button type="button" onClick={() => goToBreadcrumb(item.path)}>{item.label}</button>}
              </li>
            ))}
          </ol>
        </nav>
        <ModelStatusChip />
      </div>

      <section className={styles.progressSummary} aria-labelledby="identity-progress-heading">
        <div>
          <p className={styles.eyebrow}>Estado global · no equivale a calidad</p>
          <h2 id="identity-progress-heading">{radial.progress.covered} de {radial.progress.total} dimensiones desarrolladas</h2>
          <p className={styles.progressPercentage}>{radial.progress.percentageWithBasis}% de identidad desarrollada</p>
        </div>
        <dl>
          <div><dt>Evidencia</dt><dd>{radial.progress.supported}</dd></div>
          <div><dt>Inferidas</dt><dd>{radial.progress.inferred}</dd></div>
          <div><dt>Pendientes</dt><dd>{radial.progress.unresolved}</dd></div>
          <div className={radial.progress.contradictions ? styles.alertMetric : undefined}><dt>Contradicciones</dt><dd>{radial.progress.contradictions}</dd></div>
        </dl>
      </section>

      <div className={styles.radialWorkspace} data-panel-open={Boolean(inspectedNode)}>
        <div className={styles.ringColumn}>
          <RadialRingNavigator
            ring={currentRing}
            profileName={projection.profile.name}
            progress={radial.progress}
            depth={navigation.ringPath.length}
            onSelect={selectNode}
          />
          <RadialStatusLegend />
        </div>
        <RadialContextPanel
          node={inspectedNode}
          projection={projection}
          versions={versions}
          progress={radial.progress}
          busy={busy}
          onClose={closeContext}
          onSubmitIdentityReview={() => { void onSubmitIdentityReview(); }}
          onResolveReview={onResolveReview}
        />
      </div>

      <AnamnesisAction
        projection={projection}
        busy={busy}
        answer={answer}
        onAnswerChange={setAnswer}
        onStart={onStart}
        onSubmit={submitAnswer}
        onCancel={onCancelInterview}
      />

      <details className={styles.diagnostics}>
        <summary>Diagnóstico local y límites de autoridad</summary>
        <dl>
          <div><dt>Perfil</dt><dd><code>{projection.profile.id}</code></dd></div>
          {projection.session && <div><dt>Sesión</dt><dd><code>{projection.session.id}</code></dd></div>}
          {projection.graph && <div><dt>Ejecución</dt><dd><code>{projection.graph.graphRunId}</code></dd></div>}
          <div><dt>Navegación</dt><dd>Estado local en URL; no persistido en el grafo</dd></div>
        </dl>
      </details>
    </div>
  );
}

function AnamnesisAction({
  projection,
  busy,
  answer,
  onAnswerChange,
  onStart,
  onSubmit,
  onCancel,
}: {
  projection: CurrentInterviewProjection;
  busy: boolean;
  answer: string;
  onAnswerChange(value: string): void;
  onStart(): Promise<boolean>;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onCancel(): Promise<boolean>;
}) {
  const pending = projection.pendingReview;
  if (!projection.session && !projection.approvedIdentity) {
    return (
      <section className={styles.anamnesisDock} aria-labelledby="anamnesis-next-heading">
        <div><p className={styles.eyebrow}>Siguiente acción</p><h2 id="anamnesis-next-heading">Construir identidad con evidencia</h2><p>La Anamnesis precede cualquier espacio editorial y conserva por separado declaraciones e inferencias.</p></div>
        <button type="button" disabled={busy} onClick={() => { void onStart(); }}>Comenzar Anamnesis</button>
      </section>
    );
  }
  if (projection.pendingQuestion && projection.session && pending?.gateId === 'interview_answer_gate') {
    return (
      <section className={styles.anamnesisDock} id="current-interview" aria-labelledby="current-question-heading">
        <div className={styles.questionContext}>
          <p className={styles.eyebrow}>Entrada explícita del usuario · turno {projection.pendingQuestion.ordinal}</p>
          <h2 id="current-question-heading">{projection.pendingQuestion.text}</h2>
          <p>{projection.pendingQuestion.rationale}</p>
        </div>
        <form onSubmit={onSubmit}>
          <label htmlFor="radial-interview-answer">Tu respuesta</label>
          <textarea id="radial-interview-answer" value={answer} onChange={(event) => onAnswerChange(event.target.value)} minLength={1} maxLength={8000} rows={5} required />
          <div>
            <button type="submit" disabled={busy || !answer.trim()}>Guardar y continuar</button>
            <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => { void onCancel(); }}>Cancelar entrevista</button>
          </div>
        </form>
      </section>
    );
  }
  if (projection.approvedIdentity) {
    return (
      <section className={`${styles.anamnesisDock} ${styles.approvedDock}`}>
        <div><p className={styles.eyebrow}>Versión humana durable</p><h2>Identidad aprobada · versión {projection.approvedIdentity.version}</h2><p>El perfil puede ser elegible para un espacio editorial futuro. Ese ciclo no forma parte de Alpha 0.2.</p></div>
        <span>● Aprobado</span>
      </section>
    );
  }
  return null;
}
