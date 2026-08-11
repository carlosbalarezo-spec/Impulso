'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { CurrentInterviewProjection, IdentityVersionRecord } from '@/lib/profile-anamnesis';
import {
  ROOT_RADIAL_NAVIGATION,
  backRadialNavigation,
  findProjectedNode,
  focusRadialNode,
  immediateParentRing,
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
  liveProviderValidation: boolean;
  onStart(providerDataConsent: boolean): Promise<boolean>;
  onSubmitAnswer(answer: string): Promise<boolean>;
  onCancelInterview(): Promise<boolean>;
  onSubmitIdentityReview(): Promise<boolean>;
  onResolveReview(action: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string): Promise<boolean>;
}

interface LiveRunReport {
  provider: string | string[];
  model: string | string[];
  normalizedReasoningLevel: string | string[];
  providerCalls: number;
  retries: number;
  tokenUsage: {
    input: { value: number; reporting: string };
    output: { value: number; reporting: string };
    total: { value: number; reporting: string };
  };
  costMicros: { estimated: { value: string; reporting: string }; providerReported: { value: string; reporting: string } };
  latencyMs: { median: number; p95: number; maximum: number };
  restartObserved: boolean;
  realProviderProvenance: boolean;
}

export default function IdentityRadialExperience({
  projection,
  versions,
  busy,
  onStart,
  liveProviderValidation,
  onSubmitAnswer,
  onCancelInterview,
  onSubmitIdentityReview,
  onResolveReview,
}: IdentityRadialExperienceProps) {
  const radial = useMemo(() => projectIdentityRadial({ projection, versions }), [projection, versions]);
  const [navigation, setNavigation] = useState<RadialNavigationState>(ROOT_RADIAL_NAVIGATION);
  const [answer, setAnswer] = useState('');
  const [liveReportState, setLiveReportState] = useState<{ graphRunId: string; report: LiveRunReport }>();
  const lastTrigger = useRef<HTMLButtonElement | undefined>(undefined);
  const transitionToken = useRef(0);
  const profileId = projection.profile.id;
  const previousProfileId = useRef(profileId);
  const currentRing = resolveCurrentRing(radial.root, navigation.ringPath);
  const inspectedNode = navigation.inspectedNodeId ? findProjectedNode(radial.root, navigation.inspectedNodeId) : undefined;
  const breadcrumbs = radialBreadcrumb(radial.root, navigation);
  const parentRing = immediateParentRing(radial.root, navigation);
  const parentNodeId = navigation.inspectedNodeId ? currentRing.id : navigation.ringPath.at(-1);
  const liveReport = liveReportState && liveReportState.graphRunId === projection.graph?.graphRunId
    ? liveReportState.report
    : undefined;

  useEffect(() => {
    if (!projection.graph?.graphRunId) return;
    const controller = new AbortController();
    const activeGraphRunId = projection.graph.graphRunId;
    const graphRunId = encodeURIComponent(activeGraphRunId);
    const liveProfileId = encodeURIComponent(projection.profile.id);
    void fetch(`/api/alpha-live?graphRunId=${graphRunId}&profileId=${liveProfileId}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as { ok: boolean; report?: LiveRunReport };
        if (response.ok && body.ok && body.report) {
          setLiveReportState({ graphRunId: activeGraphRunId, report: body.report });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [projection.graph?.graphRunId, projection.profile.id, projection.turns.length, projection.graph?.completedNodeIds.length]);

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
    transitionToken.current += 1;
    const token = transitionToken.current;
    const focused = focusRadialNode(radial.root, navigation, nodeId);
    applyLocation(focused, 'replace');
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
    window.setTimeout(() => {
      if (transitionToken.current !== token) return;
      const effect = selectRadialNode(radial.root, focused, nodeId);
      applyLocation(effect.state);
    }, delay);
  }

  function focusNode(nodeId: string) {
    applyLocation(focusRadialNode(radial.root, navigation, nodeId), 'replace');
  }

  const closeContext = useCallback(() => {
    if (!navigation.inspectedNodeId) return;
    if (window.history.state?.impulsoRadial) window.history.back();
    else applyLocation({ ringPath: [...navigation.ringPath] }, 'replace');
    window.setTimeout(() => lastTrigger.current?.focus(), 0);
  }, [applyLocation, navigation]);

  function goBack() {
    transitionToken.current += 1;
    if (window.history.state?.impulsoRadial) window.history.back();
    else applyLocation(backRadialNavigation(navigation), 'replace');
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
            focusedNodeId={navigation.focusPath?.[navigation.ringPath.length]}
            parentRing={parentRing}
            parentNodeId={parentNodeId}
            leafNode={inspectedNode}
            onFocus={focusNode}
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
        liveProviderValidation={liveProviderValidation}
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
          {liveReport?.realProviderProvenance && <>
            <div><dt>Modelo real</dt><dd>{listValue(liveReport.provider)} · {listValue(liveReport.model)} · {listValue(liveReport.normalizedReasoningLevel)}</dd></div>
            <div><dt>Llamadas</dt><dd>{liveReport.providerCalls} · {liveReport.retries} reintentos</dd></div>
            <div><dt>Tokens</dt><dd>{reportedMetric(liveReport.tokenUsage.input)} entrada · {reportedMetric(liveReport.tokenUsage.output)} salida</dd></div>
            <div><dt>Costo estimado</dt><dd>{microsMetric(liveReport.costMicros.estimated)} USD · proveedor {microsMetric(liveReport.costMicros.providerReported)} USD</dd></div>
            <div><dt>Latencia</dt><dd>mediana {liveReport.latencyMs.median} ms · p95 {liveReport.latencyMs.p95} ms</dd></div>
            <div><dt>Reinicio</dt><dd>{liveReport.restartObserved ? 'Observado entre llamadas' : 'Aún no observado'}</dd></div>
          </>}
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
  liveProviderValidation,
  onSubmit,
  onCancel,
}: {
  projection: CurrentInterviewProjection;
  busy: boolean;
  answer: string;
  onAnswerChange(value: string): void;
  onStart(providerDataConsent: boolean): Promise<boolean>;
  liveProviderValidation: boolean;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onCancel(): Promise<boolean>;
}) {
  const pending = projection.pendingReview;
  const [providerDataConsent, setProviderDataConsent] = useState(false);
  if (!projection.session && !projection.approvedIdentity) {
    return (
      <section className={styles.anamnesisDock} aria-labelledby="anamnesis-next-heading">
        <div><p className={styles.eyebrow}>Siguiente acción</p><h2 id="anamnesis-next-heading">Construir identidad con evidencia</h2><p>La Anamnesis precede cualquier espacio editorial y conserva por separado declaraciones e inferencias.</p></div>
        <div>
          {liveProviderValidation && <label className={styles.dataRoutingConsent}><input type="checkbox" checked={providerDataConsent} onChange={(event) => setProviderDataConsent(event.target.checked)} /> Entiendo que, si el estado indica «Modelo real activo», el proveedor seleccionado recibirá solo el contexto de entrevista relevante para cada llamada.</label>}
          <button type="button" disabled={busy || (liveProviderValidation && !providerDataConsent)} onClick={() => { void onStart(providerDataConsent); }}>Comenzar Anamnesis</button>
        </div>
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
        <div><p className={styles.eyebrow}>Versión humana durable</p><h2>Identidad aprobada · versión {projection.approvedIdentity.version}</h2><p>Este perfil es elegible para el ciclo editorial de Fase 4, que conserva la IdentityVersion aprobada como puerta de entrada.</p></div>
        <div>
          <span>● Aprobado</span>
          <a href={`/editorial?profileId=${encodeURIComponent(projection.profile.id)}`}>Abrir ciclo editorial</a>
        </div>
      </section>
    );
  }
  return null;
}

function listValue(value: string | string[]): string {
  return Array.isArray(value) ? value.join(', ') : value;
}

function reportedMetric(value: { value: number; reporting: string }): string {
  return value.reporting === 'not_reported' ? 'no reportado' : `${value.value}${value.reporting === 'partial' ? ' (parcial)' : ''}`;
}

function microsMetric(value: { value: string; reporting: string }): string {
  if (value.reporting === 'not_reported') return 'no reportado';
  const micros = value.value.padStart(7, '0');
  const dollars = `${micros.slice(0, -6)}.${micros.slice(-6)}`.replace(/\.0+$/, '');
  return `${dollars}${value.reporting === 'partial' ? ' (parcial)' : ''}`;
}
