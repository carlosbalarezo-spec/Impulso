'use client';

import type { CSSProperties, FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { EditorialWorkspaceProjection } from '@/lib/editorial-workflow/types';
import type { ProductionWorkspaceProjection } from '@/lib/production-workflow/types';
import styles from './editorial-workspace.module.css';
import { productCsrfHeader } from '../product-csrf';
import { ProductionPanel, ProductionReviewPanel } from './production-panels';

type ProfileSummary = { id: string; name: string; status: string; selected: boolean };
type RootRouteId = 'detectar' | 'evaluar' | 'narrar' | 'visualizar' | 'verificar' | 'preparar' | 'medir' | 'aprender';
type RouteNode = { id: RootRouteId; label: string; description: string; phase: 4 | 5 | 6 | 7; children: Array<{ id: string; label: string }> };

const ROUTES: RouteNode[] = [
  { id: 'detectar', label: 'Detectar', description: 'Importa fuentes manuales y observa su cola.', phase: 4, children: [{ id: 'fuentes', label: 'Fuentes' }, { id: 'cola', label: 'Cola' }, { id: 'corroboracion', label: 'Corroboración' }, { id: 'monitoreo', label: 'Monitoreo' }] },
  { id: 'evaluar', label: 'Evaluar', description: 'Inspecciona score, política, claims y riesgos.', phase: 4, children: [{ id: 'relevancia', label: 'Relevancia' }, { id: 'riesgo', label: 'Riesgo' }, { id: 'fuente', label: 'Fuente' }, { id: 'prioridad', label: 'Prioridad' }] },
  { id: 'narrar', label: 'Narrar', description: 'Revisa notas, guiones y citas.', phase: 4, children: [{ id: 'angulo', label: 'Ángulo' }, { id: 'hook', label: 'Hook' }, { id: 'voz', label: 'Voz' }, { id: 'citas', label: 'Citas' }] },
  { id: 'visualizar', label: 'Visualizar', description: 'Construye el paquete, storyboard y manifiesto de assets desde un guion aprobado.', phase: 5, children: [{ id: 'clips', label: 'Clips' }, { id: 'overlays', label: 'Overlays' }, { id: 'prompt', label: 'Prompt' }, { id: 'disclosure', label: 'Disclosure' }] },
  { id: 'verificar', label: 'Verificar', description: 'Resuelve revisiones humanas visibles.', phase: 4, children: [{ id: 'fuentes', label: 'Fuentes' }, { id: 'riesgos', label: 'Riesgos' }, { id: 'bloqueos', label: 'Bloqueos' }, { id: 'aprobacion', label: 'Aprobación humana' }] },
  { id: 'preparar', label: 'Preparar', description: 'Reservado para publicación y distribución.', phase: 6, children: [{ id: 'checklist', label: 'Checklist' }, { id: 'copy', label: 'Copy' }, { id: 'exportar', label: 'Exportar' }, { id: 'retener', label: 'Retener' }] },
  { id: 'medir', label: 'Medir', description: 'Reservado para métricas verificadas.', phase: 6, children: [{ id: 'vistas', label: 'Vistas' }, { id: 'retencion', label: 'Retención' }, { id: 'comentarios', label: 'Comentarios' }, { id: 'sentimiento', label: 'Sentimiento' }] },
  { id: 'aprender', label: 'Aprender', description: 'Reservado para aprendizaje revisado.', phase: 6, children: [{ id: 'patrones', label: 'Patrones' }, { id: 'ajustes', label: 'Ajustes' }, { id: 'memoria', label: 'Memoria' }, { id: 'detectar-mejor', label: 'Detectar mejor' }] },
];

export default function EditorialWorkspace() {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profileId, setProfileId] = useState('');
  const [workspace, setWorkspace] = useState<EditorialWorkspaceProjection>();
  const [production, setProduction] = useState<ProductionWorkspaceProjection>();
  const [selectedRoot, setSelectedRoot] = useState<RootRouteId>('detectar');
  const [selectedChild, setSelectedChild] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const loadWorkspace = useCallback(async (targetProfileId: string) => {
    const [response, productionResponse] = await Promise.all([
      fetch(`/api/editorial-workflow?profileId=${encodeURIComponent(targetProfileId)}`, { cache: 'no-store' }),
      fetch(`/api/production-workflow?profileId=${encodeURIComponent(targetProfileId)}`, { cache: 'no-store' }),
    ]);
    const body = await response.json() as { ok: boolean; workspace?: EditorialWorkspaceProjection; error?: { message: string } };
    const productionBody = await productionResponse.json() as { ok: boolean; workspace?: ProductionWorkspaceProjection; error?: { message: string } };
    if (!response.ok || !body.ok || !body.workspace) throw new Error(body.error?.message ?? 'No se pudo cargar el workspace editorial.');
    if (!productionResponse.ok || !productionBody.ok || !productionBody.workspace) throw new Error(productionBody.error?.message ?? 'No se pudo cargar el workspace de producción.');
    setWorkspace(body.workspace); setProduction(productionBody.workspace);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/profile-anamnesis', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as { ok: boolean; profiles?: ProfileSummary[]; error?: { message: string } };
        if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'No se pudieron cargar los perfiles.');
        const available = body.profiles ?? [];
        setProfiles(available);
        const fromUrl = new URLSearchParams(window.location.search).get('profileId');
        const selected = available.find((profile) => profile.id === fromUrl) ?? available.find((profile) => profile.selected) ?? available[0];
        if (!selected) throw new Error('No hay perfiles disponibles.');
        setProfileId(selected.id);
        await loadWorkspace(selected.id);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'No se pudo abrir el workspace editorial y de producción.');
      });
    return () => controller.abort();
  }, [loadWorkspace]);

  async function selectProfile(nextProfileId: string) {
    setProfileId(nextProfileId);
    setWorkspace(undefined);
    setProduction(undefined);
    setError(undefined);
    window.history.replaceState({}, '', `/editorial?profileId=${encodeURIComponent(nextProfileId)}`);
    try { await loadWorkspace(nextProfileId); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'No se pudo cambiar de perfil.'); }
  }

  async function command(commandName: string, payload: Record<string, unknown>) {
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const response = await fetch('/api/editorial-workflow', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...productCsrfHeader() }, body: JSON.stringify({ command: commandName, ...payload }),
      });
      const body = await response.json() as { ok: boolean; workspace?: EditorialWorkspaceProjection; error?: { message: string } };
      if (!response.ok || !body.ok || !body.workspace) throw new Error(body.error?.message ?? 'El comando editorial falló.');
      setWorkspace(body.workspace); setMessage('Comando registrado en el grafo durable.'); return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'El comando editorial falló.'); return false;
    } finally { setBusy(false); }
  }

  async function productionCommand(commandName: string, payload: Record<string, unknown>) {
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const response = await fetch('/api/production-workflow', { method: 'POST', headers: { 'Content-Type': 'application/json', ...productCsrfHeader() }, body: JSON.stringify({ command: commandName, ...payload }) });
      const body = await response.json() as { ok: boolean; workspace?: ProductionWorkspaceProjection; error?: { message: string } };
      if (!response.ok || !body.ok || !body.workspace) throw new Error(body.error?.message ?? 'El comando de producción falló.');
      setProduction(body.workspace); setMessage('Comando registrado en el grafo durable de producción.'); return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'El comando de producción falló.'); return false; }
    finally { setBusy(false); }
  }

  const activeRoute = ROUTES.find((route) => route.id === selectedRoot)!;
  const activeProfile = profiles.find((profile) => profile.id === profileId);
  const childLabel = activeRoute.children.find((child) => child.id === selectedChild)?.label;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div><p className={styles.kicker}>IMPULSO · Fases 4–5</p><h1>Editorial y producción con evidencia</h1><p>Fuente → guion aprobado → paquete de producción → QA audiovisual → aprobación humana final.</p></div>
        <div className={styles.headerActions}>
          <label>Perfil activo<select value={profileId} onChange={(event) => { void selectProfile(event.target.value); }}>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label>
          <a href={`/?profileId=${encodeURIComponent(profileId)}`}>Volver a Identidad</a>
        </div>
      </header>
      <section className={styles.identityGate} aria-label="Puerta de entrada editorial">
        <div><span>Perfil</span><strong>{activeProfile?.name ?? 'Cargando…'}</strong></div><div><span>IdentityVersion activa</span><strong>{workspace?.activeIdentityVersion ? `v${workspace.activeIdentityVersion}` : '—'}</strong></div><div><span>Autoridad</span><strong>Graph + ReviewTask</strong></div><div><span>Estado</span><strong>{workspace?.eligible ? 'Elegible' : 'Validando'}</strong></div>
      </section>
      {message && <p className={styles.success} role="status">{message}</p>}{error && <p className={styles.error} role="alert">{error}</p>}
      <nav className={styles.breadcrumb} aria-label="Ruta editorial"><button type="button" onClick={() => setSelectedChild(undefined)}>Ciclo editorial</button><span aria-hidden="true">/</span><button type="button" onClick={() => setSelectedChild(undefined)} aria-current={!selectedChild ? 'page' : undefined}>{activeRoute.label}</button>{selectedChild && <><span aria-hidden="true">/</span><span aria-current="page">{childLabel}</span></>}</nav>
      <div className={styles.workspace}>
        <section className={styles.radialColumn} aria-labelledby="radial-heading">
          <div className={styles.radialHeading}><p className={styles.kicker}>Navegación radial · no ejecuta nodos</p><h2 id="radial-heading">{childLabel ?? activeRoute.label}</h2></div>
          <RadialNavigation route={activeRoute} selectedRoot={selectedRoot} selectedChild={selectedChild} onRoot={(id) => { setSelectedRoot(id); setSelectedChild(undefined); }} onChild={setSelectedChild} />
          <ol className={styles.equivalentList} aria-label="Lista equivalente de rutas editoriales">{ROUTES.map((route) => <li key={route.id}><button type="button" aria-current={selectedRoot === route.id ? 'page' : undefined} onClick={() => { setSelectedRoot(route.id); setSelectedChild(undefined); }}>{route.label}<span>Fase {route.phase}</span></button></li>)}</ol>
        </section>
        <section className={styles.contextPanel} aria-live="polite">
          <p className={styles.kicker}>Contexto de ruta</p><h2>{activeRoute.label}{childLabel ? ` · ${childLabel}` : ''}</h2><p>{activeRoute.description}</p>
          {selectedRoot === 'visualizar' ? <ProductionPanel profileId={profileId} workspace={production} busy={busy} command={productionCommand} /> : selectedRoot === 'verificar' ? <><ReviewPanel profileId={profileId} workspace={workspace} busy={busy} command={command} /><ProductionReviewPanel profileId={profileId} workspace={production} busy={busy} command={productionCommand} /></> : activeRoute.phase !== 4 ? <UnavailablePhase phase={activeRoute.phase} /> : selectedRoot === 'detectar' ? <DetectPanel profileId={profileId} workspace={workspace} busy={busy} command={command} /> : selectedRoot === 'evaluar' ? <EvaluatePanel workspace={workspace} /> : <NarratePanel workspace={workspace} />}
        </section>
      </div>
    </main>
  );
}

function RadialNavigation({ route, selectedRoot, selectedChild, onRoot, onChild }: { route: RouteNode; selectedRoot: RootRouteId; selectedChild?: string; onRoot(id: RootRouteId): void; onChild(id: string | undefined): void }) {
  const nodes: Array<{ id: string; label: string; phase?: number }> = selectedChild === undefined ? ROUTES : route.children;
  return <div className={styles.ring} data-depth={selectedChild ? 'child' : 'root'}>
    <div className={styles.ringCenter}>{selectedChild ? <button type="button" onClick={() => onChild(undefined)}><span aria-hidden="true">←</span> {route.label}</button> : <><span>Ciclo</span><strong>Editorial</strong><small>Fases 4–5</small></>}</div>
    {nodes.map((node, index) => {
      const child = node.phase === undefined; const rootId = child ? selectedRoot : node.id as RootRouteId;
      return <button type="button" key={node.id} className={styles.ringNode} style={{ '--angle': `${(360 / nodes.length) * index}deg` } as CSSProperties} aria-current={child ? node.id === selectedChild ? 'page' : undefined : rootId === selectedRoot ? 'page' : undefined} onClick={() => child ? onChild(node.id) : onRoot(rootId)}><span>{node.label}</span>{node.phase && <small>F{node.phase}</small>}</button>;
    })}
    {!selectedChild && <button type="button" className={styles.enterChildren} onClick={() => onChild(route.children[0].id)}>Explorar {route.label} →</button>}
  </div>;
}

type PanelProps = { profileId: string; workspace?: EditorialWorkspaceProjection; busy: boolean; command(action: string, payload: Record<string, unknown>): Promise<boolean> };

function DetectPanel({ profileId, workspace, busy, command }: PanelProps) {
  const [showForm, setShowForm] = useState(false); const [withSecondSource, setWithSecondSource] = useState(true);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); const primary = sourceFromForm(data, 'primary'); const secondary = withSecondSource ? sourceFromForm(data, 'secondary') : undefined; const sources = secondary ? [primary, secondary] : [primary];
    const ok = await command('start_editorial_run', { commandId: commandId('editorial-start'), profileId, sources, claims: [{ text: String(data.get('claim')), evidenceIndexes: sources.map((_, index) => index) }], note: { headline: String(data.get('headline')), summary: String(data.get('summary')), whyItMatters: String(data.get('whyItMatters')), angle: String(data.get('angle')), stance: String(data.get('stance')), counterArgument: String(data.get('counterArgument')), safetyNotes: ['No diagnosticar, no humillar y no presentar inferencias como hechos.'] } });
    if (ok) { event.currentTarget.reset(); setShowForm(false); }
  }
  return <><div className={styles.panelToolbar}><button type="button" onClick={() => setShowForm((value) => !value)}>{showForm ? 'Cerrar importación' : 'Importar fuente manual'}</button><span>{workspace?.sources.length ?? 0} fuentes · {workspace?.runs.length ?? 0} ejecuciones</span></div>
    {showForm && <form className={styles.importForm} onSubmit={submit}><fieldset><legend>Fuente principal</legend><SourceFields prefix="primary" /></fieldset><label className={styles.check}><input type="checkbox" checked={withSecondSource} onChange={(event) => setWithSecondSource(event.target.checked)} /> Añadir una segunda fuente para revisión</label>{withSecondSource && <fieldset><legend>Segunda fuente</legend><SourceFields prefix="secondary" /></fieldset>}<fieldset><legend>Claim y nota editorial</legend><label>Claim factual<textarea name="claim" required maxLength={500} /></label><label>Titular editorial<input name="headline" required maxLength={220} /></label><label>Resumen<textarea name="summary" required maxLength={1500} /></label><label>Por qué importa<textarea name="whyItMatters" required maxLength={1500} /></label><label>Ángulo<textarea name="angle" required maxLength={1000} /></label><label>Postura<textarea name="stance" required maxLength={1000} /></label><label>Contrargumento<textarea name="counterArgument" required maxLength={1000} /></label></fieldset><button type="submit" disabled={busy}>Iniciar ejecución editorial</button></form>}
    <div className={styles.cardList}>{workspace?.runs.map((run) => <article key={run.id} className={styles.card}><p>{run.status.replaceAll('_', ' ')}</p><h3>{workspace.candidates.find((candidate) => candidate.id === run.candidateId)?.title ?? 'Evaluación en curso'}</h3><dl><div><dt>Run</dt><dd>{shortId(run.id)}</dd></div><div><dt>Identity</dt><dd>v{run.identityVersion}</dd></div><div><dt>Fuentes</dt><dd>{run.sourceItemIds.length}</dd></div></dl><ul className={styles.sourceList}>{run.sourceItemIds.map((id) => { const source = workspace.sources.find((item) => item.id === id); return source ? <li key={id}><span data-mock={source.mock}>{source.mock ? 'SIMULADO' : 'FUENTE MANUAL'}</span>{source.sourceName} · {source.verificationStatus === 'human_verified' ? 'verificada por ReviewTask' : 'pendiente de verificación'}</li> : null; })}</ul></article>)}</div></>;
}

function EvaluatePanel({ workspace }: { workspace?: EditorialWorkspaceProjection }) {
  if (!workspace?.candidates.length) return <EmptyState text="Importa una fuente para iniciar una evaluación versionada." />;
  return <div className={styles.cardList}>{workspace.candidates.map((candidate) => <article key={candidate.id} className={styles.card}><p>{candidate.recommendation}</p><h3>{candidate.title}</h3><div className={styles.score}>{candidate.score}<span>/100</span></div><dl>{Object.entries(candidate.scoreBreakdown).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl><h4>Claims</h4><ul>{candidate.claimIds.map((id) => { const claim = workspace.claims.find((item) => item.id === id); return <li key={id}><strong>{claim?.status}</strong> {claim?.text}</li>; })}</ul></article>)}</div>;
}

function NarratePanel({ workspace }: { workspace?: EditorialWorkspaceProjection }) {
  if (!workspace?.notes.length) return <EmptyState text="La nota aparecerá después de corroborar todos los claims." />;
  return <div className={styles.cardList}>{workspace.notes.map((note) => <article key={note.id} className={styles.card}><p>Nota r{note.revision} · {note.status}</p><h3>{note.content.headline}</h3><p>{note.content.summary}</p><blockquote>{note.content.stance}</blockquote><h4>Citas</h4><ul>{note.citationIds.map((id) => { const citation = workspace.citations.find((item) => item.id === id); return <li key={id}><span>{citation?.spoken}</span> <a href={citation?.sourceUrl} target="_blank" rel="noreferrer">{citation?.onScreen}</a></li>; })}</ul></article>)}{workspace.scriptDrafts.map((script) => <article key={script.id} className={styles.card}><p>Guion r{script.revision} · {script.status}</p><h3>{script.title}</h3><ol>{script.segments.map((segment) => <li key={segment.id}><strong>{segment.kind}</strong><p>{segment.narration}</p>{segment.spokenCitationIds.length > 0 && <small>{segment.spokenCitationIds.length} citas habladas · {segment.onScreenCitationIds.length} en pantalla</small>}</li>)}</ol></article>)}{workspace.scriptVersions.map((script) => <article key={script.id} className={`${styles.card} ${styles.approvedCard}`}><p>ScriptVersion v{script.version}</p><h3>{script.title}</h3><p>Inmutable · aprobado por {script.approval.reviewerRole}</p><code>{shortId(script.immutableHash)}</code></article>)}</div>;
}

function ReviewPanel({ profileId, workspace, busy, command }: PanelProps) {
  const [notes, setNotes] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [verifiedSourceIds, setVerifiedSourceIds] = useState<string[]>([]);
  const pending = workspace?.pendingReviews ?? [];
  if (!pending.length) return <EmptyState text="No hay ReviewTasks pendientes para este perfil." />;

  async function resolve(task: EditorialWorkspaceProjection['pendingReviews'][number], action: string) {
    const base = { commandId: commandId('editorial-review'), profileId, graphRunId: task.graphRunId, reviewTaskId: task.id, action, notes: notes || undefined };
    let ok: boolean;
    if (task.gateId === 'corroboration_gate' && action === 'edit_and_approve') {
      const claims = workspace?.claims.filter((item) => item.graphRunId === task.graphRunId && item.status !== 'corroborated') ?? [];
      const hasNewSource = Boolean(sourceName && sourceUrl && evidenceText);
      ok = await command('resolve_corroboration', {
        ...base,
        verifiedSourceIds: verifiedSourceIds.filter((id) => workspace?.sources.some((source) => source.id === id && source.graphRunId === task.graphRunId)),
        ...(hasNewSource ? {
          sources: [{ title: sourceName, sourceName, sourceUrl, verificationStatus: 'human_verified', evidenceKind: 'paraphrase', evidenceText, mock: false }],
          claimEvidence: claims.map((claim) => ({ claimId: claim.id, evidenceIndexes: [0] })),
        } : {}),
      });
    } else {
      ok = await command(task.gateId === 'script_approval_gate' ? 'resolve_script_review' : 'resolve_editorial_review', base);
    }
    if (ok) {
      setNotes(''); setSourceName(''); setSourceUrl(''); setEvidenceText(''); setVerifiedSourceIds([]);
    }
  }
  return <div className={styles.cardList}>{pending.map((task) => {
    const runSources = workspace?.sources.filter((source) => source.graphRunId === task.graphRunId) ?? [];
    const completeNewSource = Boolean(sourceName && sourceUrl && evidenceText);
    const partialNewSource = Boolean(sourceName || sourceUrl || evidenceText) && !completeNewSource;
    const selectedForRun = verifiedSourceIds.filter((id) => runSources.some((source) => source.id === id));
    return <article key={task.id} className={styles.reviewCard}>
      <p>ReviewTask · {task.gateId}</p><h3>{task.requiredRole}</h3>
      <dl><div><dt>Run</dt><dd>{shortId(task.graphRunId)}</dd></div><div><dt>Creado</dt><dd>{new Date(task.createdAt).toLocaleString('es')}</dd></div></dl>
      {task.gateId === 'corroboration_gate' && <>
        <fieldset><legend>Fuentes existentes por verificar</legend>{runSources.map((source) => <label className={styles.check} key={source.id}><input type="checkbox" checked={source.verificationStatus === 'human_verified' || verifiedSourceIds.includes(source.id)} disabled={source.verificationStatus === 'human_verified'} onChange={(event) => setVerifiedSourceIds((current) => event.target.checked ? [...new Set([...current, source.id])] : current.filter((id) => id !== source.id))} /> {source.sourceName} · {source.verificationStatus === 'human_verified' ? 'verificada' : 'pendiente'}</label>)}</fieldset>
        <fieldset><legend>Nueva fuente corroborante opcional</legend><label>Fuente<input value={sourceName} onChange={(event) => setSourceName(event.target.value)} /></label><label>URL<input type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} /></label><label>Evidencia breve<textarea value={evidenceText} onChange={(event) => setEvidenceText(event.target.value)} maxLength={500} /></label></fieldset>
      </>}
      <label>Notas de revisión<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} /></label>
      <div className={styles.reviewActions}>{task.availableActions.map((action) => <button key={action} type="button" disabled={busy || (action === 'request_revision' && !notes.trim()) || (task.gateId === 'corroboration_gate' && action === 'edit_and_approve' && (partialNewSource || (!completeNewSource && selectedForRun.length === 0)))} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action)}</button>)}</div>
    </article>;
  })}</div>;
}

function SourceFields({ prefix }: { prefix: string }) { return <div className={styles.fieldGrid}><label>Nombre de fuente<input name={`${prefix}SourceName`} required /></label><label>URL<input name={`${prefix}SourceUrl`} type="url" required /></label><label>Título<input name={`${prefix}Title`} required maxLength={300} /></label><label>Fecha publicada<input name={`${prefix}PublishedAt`} type="datetime-local" /></label><label className={styles.fullField}>Evidencia breve<textarea name={`${prefix}Evidence`} required maxLength={500} /></label><p className={styles.fullField}>La importación queda pendiente hasta que un ReviewTask registre la verificación humana.</p><label className={styles.check}><input name={`${prefix}Mock`} type="checkbox" /> Fixture/simulación visible</label></div>; }
function sourceFromForm(data: FormData, prefix: string) { const published = String(data.get(`${prefix}PublishedAt`) ?? ''); return { title: String(data.get(`${prefix}Title`)), sourceName: String(data.get(`${prefix}SourceName`)), sourceUrl: String(data.get(`${prefix}SourceUrl`)), publishedAt: published ? new Date(published).toISOString() : undefined, verificationStatus: 'manual_unverified', evidenceKind: 'paraphrase', evidenceText: String(data.get(`${prefix}Evidence`)), mock: data.get(`${prefix}Mock`) === 'on' }; }
function UnavailablePhase({ phase }: { phase: number }) { return <div className={styles.unavailable}><strong>Fuera del alcance actual</strong><p>Esta ruta pertenece a Fase {phase}. Seleccionarla no ejecuta nodos ni crea datos.</p></div>; }
function EmptyState({ text }: { text: string }) { return <div className={styles.empty}><p>{text}</p></div>; }
function commandId(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }
function shortId(value: string) { return value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value; }
function actionLabel(action: string) { return ({ approve: 'Aprobar', reject: 'Rechazar', request_revision: 'Pedir revisión', cancel: 'Cancelar', edit_and_approve: 'Verificar y continuar' } as Record<string, string>)[action] ?? action; }
