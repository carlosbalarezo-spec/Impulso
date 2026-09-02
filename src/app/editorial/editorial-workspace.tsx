'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { EditorialWorkspaceProjection } from '@/lib/editorial-workflow/types';
import type { ProductionWorkspaceProjection } from '@/lib/production-workflow/types';
import styles from './editorial-workspace.module.css';
import { productCsrfHeader } from '../product-csrf';
import { ProductionPanel, ProductionReviewPanel } from './production-panels';

type ProfileSummary = { id: string; name: string; status: string; selected: boolean };
type SectionId = 'hoy' | 'radar' | 'candidatos' | 'guiones' | 'produccion' | 'publicaciones' | 'analitica';
type NavigationItem = { id: SectionId; label: string; description: string; available: boolean };

const NAVIGATION: NavigationItem[] = [
  { id: 'hoy', label: 'Hoy', description: 'Trabajo, bloqueos, aprobaciones y próximas acciones.', available: true },
  { id: 'radar', label: 'Radar', description: 'Registro manual de fuentes reales y monitoreo disponible.', available: true },
  { id: 'candidatos', label: 'Candidatos', description: 'Cola priorizada, evidencia y decisión editorial humana.', available: true },
  { id: 'guiones', label: 'Guiones', description: 'Notas, guiones, citas y versiones aprobadas.', available: true },
  { id: 'produccion', label: 'Producción', description: 'Paquetes, assets, QA y aprobación humana final.', available: true },
  { id: 'publicaciones', label: 'Publicaciones', description: 'Exportación y publicación verificable.', available: false },
  { id: 'analitica', label: 'Analítica', description: 'Resultados medidos y aprendizaje del próximo ciclo.', available: false },
];

export default function EditorialWorkspace() {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profileId, setProfileId] = useState('');
  const [workspace, setWorkspace] = useState<EditorialWorkspaceProjection>();
  const [production, setProduction] = useState<ProductionWorkspaceProjection>();
  const [section, setSection] = useState<SectionId>('hoy');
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
        if (!controller.signal.aborted) setError(friendlyError(caught, 'No se pudo abrir el workspace editorial y de producción.'));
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
    catch (caught) { setError(friendlyError(caught, 'No se pudo cambiar de perfil.')); }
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
      setError(friendlyError(caught, 'El comando editorial falló.')); return false;
    } finally { setBusy(false); }
  }

  async function productionCommand(commandName: string, payload: Record<string, unknown>) {
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const response = await fetch('/api/production-workflow', { method: 'POST', headers: { 'Content-Type': 'application/json', ...productCsrfHeader() }, body: JSON.stringify({ command: commandName, ...payload }) });
      const body = await response.json() as { ok: boolean; workspace?: ProductionWorkspaceProjection; error?: { message: string } };
      if (!response.ok || !body.ok || !body.workspace) throw new Error(body.error?.message ?? 'El comando de producción falló.');
      setProduction(body.workspace); setMessage('Comando registrado en el grafo durable de producción.'); return true;
    } catch (caught) { setError(friendlyError(caught, 'El comando de producción falló.')); return false; }
    finally { setBusy(false); }
  }

  async function exportOpenMontagePackage(graphRunId: string) {
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const response = await fetch('/api/production-workflow/openmontage/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...productCsrfHeader() }, body: JSON.stringify({ profileId, graphRunId }),
      });
      if (!response.ok) {
        const body = await response.json() as { error?: { message?: string } };
        throw new Error(body.error?.message ?? 'No se pudo exportar el paquete OpenMontage.');
      }
      const blob = await response.blob();
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href; anchor.download = attachmentName(response.headers.get('content-disposition')) ?? 'impulso-video-brief-v1.json';
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(href);
      await loadWorkspace(profileId); setMessage('VideoBrief v1 exportado de forma idempotente y ligado al guion aprobado.'); return true;
    } catch (caught) { setError(friendlyError(caught, 'No se pudo exportar el paquete OpenMontage.')); return false; }
    finally { setBusy(false); }
  }

  async function importOpenMontageResult(form: FormData) {
    setBusy(true); setError(undefined); setMessage(undefined);
    try {
      const response = await fetch('/api/production-workflow/openmontage/import', { method: 'POST', headers: productCsrfHeader(), body: form });
      const body = await response.json() as { ok: boolean; workspace?: ProductionWorkspaceProjection; error?: { message: string } };
      if (!response.ok || !body.ok || !body.workspace) throw new Error(body.error?.message ?? 'La importación OpenMontage falló.');
      setProduction(body.workspace); setMessage('Resultado verificado; el video quedó listo para revisión humana final.'); return true;
    } catch (caught) { setError(friendlyError(caught, 'La importación OpenMontage falló.')); return false; }
    finally { setBusy(false); }
  }

  const activeSection = NAVIGATION.find((item) => item.id === section)!;
  const activeProfile = profiles.find((profile) => profile.id === profileId);

  return (
    <main className={styles.page}>
      <div className={styles.appFrame}>
        <aside className={styles.sidebar}>
          <Link className={styles.logo} href="/editorial"><span>IM</span><strong>IMPULSO</strong></Link>
          <nav aria-label="Operaciones editoriales"><ul>{NAVIGATION.map((item) => <li key={item.id}><button type="button" aria-current={section === item.id ? 'page' : undefined} data-available={item.available} onClick={() => setSection(item.id)}><span>{item.label}</span>{!item.available && <small>Próximo</small>}</button></li>)}</ul></nav>
          <div className={styles.sidebarSecondary}><Link href={`/workspace?profileId=${encodeURIComponent(profileId)}`}>Identidad y configuración</Link><Link href="/">Cambiar de Impulse</Link></div>
        </aside>
        <div className={styles.mainColumn}>
          <header className={styles.header}>
            <div><p className={styles.kicker}>Operaciones editoriales</p><h1>¿Qué vamos a publicar hoy?</h1><p>De una fuente real a una decisión humana, con evidencia y próximos pasos visibles.</p></div>
            <div className={styles.headerActions}><label>Perfil activo<select value={profileId} onChange={(event) => { void selectProfile(event.target.value); }}>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label></div>
          </header>
          <section className={styles.identityGate} aria-label="Contexto editorial">
            <div><span>Perfil</span><strong>{activeProfile?.name ?? 'Cargando…'}</strong></div><div><span>IdentityVersion activa</span><strong>{workspace?.activeIdentityVersion ? `v${workspace.activeIdentityVersion}` : '—'}</strong></div><div><span>Candidatos</span><strong>{workspace?.candidates.length ?? 0}</strong></div><div><span>Aprobaciones pendientes</span><strong>{(workspace?.pendingReviews.length ?? 0) + (production?.pendingReviews.length ?? 0)}</strong></div>
          </section>
          {message && <p className={styles.success} role="status">{message}</p>}{error && <p className={styles.error} role="alert">{error}</p>}
          <section className={styles.sectionContent} aria-live="polite">
            <header className={styles.sectionHeader}><p className={styles.kicker}>{activeSection.available ? 'Disponible' : 'Próximo'}</p><h2>{activeSection.label}</h2><p>{activeSection.description}</p></header>
            <SectionPanel section={section} profileId={profileId} workspace={workspace} production={production} busy={busy} command={command} productionCommand={productionCommand} exportOpenMontagePackage={exportOpenMontagePackage} importOpenMontageResult={importOpenMontageResult} />
          </section>
        </div>
      </div>
    </main>
  );
}

function SectionPanel({ section, profileId, workspace, production, busy, command, productionCommand, exportOpenMontagePackage, importOpenMontageResult }: {
  section: SectionId;
  profileId: string;
  workspace?: EditorialWorkspaceProjection;
  production?: ProductionWorkspaceProjection;
  busy: boolean;
  command(action: string, payload: Record<string, unknown>): Promise<boolean>;
  productionCommand(action: string, payload: Record<string, unknown>): Promise<boolean>;
  exportOpenMontagePackage(graphRunId: string): Promise<boolean>;
  importOpenMontageResult(form: FormData): Promise<boolean>;
}) {
  if (section === 'hoy') return <TodayPanel profileId={profileId} workspace={workspace} production={production} busy={busy} command={command} />;
  if (section === 'radar') return <DetectPanel profileId={profileId} workspace={workspace} busy={busy} command={command} />;
  if (section === 'candidatos') return <CandidatePanel profileId={profileId} workspace={workspace} busy={busy} command={command} />;
  if (section === 'guiones') return <NarratePanel workspace={workspace} />;
  if (section === 'produccion') return <><ProductionPanel profileId={profileId} workspace={production} busy={busy} command={productionCommand} exportPackage={exportOpenMontagePackage} /><ProductionReviewPanel profileId={profileId} workspace={production} busy={busy} command={productionCommand} exportPackage={exportOpenMontagePackage} importResult={importOpenMontageResult} /></>;
  return <UnavailablePhase phase={6} />;
}

function TodayPanel({ profileId, workspace, production, busy, command }: PanelProps & { production?: ProductionWorkspaceProjection }) {
  const pendingCandidates = workspace?.candidates.filter((candidate) => ['evaluated', 'needs_corroboration', 'ready_for_note', 'in_review'].includes(candidate.status)) ?? [];
  const approvedScripts = workspace?.scriptVersions.length ?? 0;
  const productionBlockers = production?.runs.filter((run) => run.status !== 'completed').length ?? 0;
  return <div className={styles.todayGrid}>
    <section className={styles.todaySummary}><div><span>Por decidir</span><strong>{pendingCandidates.length}</strong><small>candidatos activos</small></div><div><span>Listos para producción</span><strong>{approvedScripts}</strong><small>guiones aprobados</small></div><div><span>En producción / QA</span><strong>{productionBlockers}</strong><small>paquetes no completados</small></div></section>
    <section className={styles.todayQueue}><div className={styles.panelToolbar}><div><p className={styles.kicker}>Próxima acción</p><h3>Decisiones humanas pendientes</h3></div><span>{workspace?.pendingReviews.length ?? 0} editoriales</span></div><ReviewPanel profileId={profileId} workspace={workspace} busy={busy} command={command} /></section>
    {!pendingCandidates.length && !workspace?.pendingReviews.length && <EmptyState text="No hay candidatos pendientes. Abre Radar para registrar una fuente y crear el próximo candidato." />}
  </div>;
}

type PanelProps = { profileId: string; workspace?: EditorialWorkspaceProjection; busy: boolean; command(action: string, payload: Record<string, unknown>): Promise<boolean> };

function DetectPanel({ profileId, workspace, busy, command }: PanelProps) {
  const [showForm, setShowForm] = useState(false); const [withSecondSource, setWithSecondSource] = useState(true);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); const primary = sourceFromForm(data, 'primary'); const secondary = withSecondSource ? sourceFromForm(data, 'secondary') : undefined; const sources = secondary ? [primary, secondary] : [primary];
    const ok = await command('start_editorial_run', { commandId: commandId('editorial-start'), profileId, sources, claims: [{ text: String(data.get('claim')), evidenceIndexes: sources.map((_, index) => index) }], note: { headline: String(data.get('headline')), summary: String(data.get('summary')), whyItMatters: String(data.get('whyItMatters')), angle: String(data.get('angle')), stance: String(data.get('stance')), counterArgument: String(data.get('counterArgument')), safetyNotes: ['No diagnosticar, no humillar y no presentar inferencias como hechos.'] } });
    if (ok) { form.reset(); setShowForm(false); }
  }
  return <><div className={styles.panelToolbar}><button type="button" onClick={() => setShowForm((value) => !value)}>{showForm ? 'Cerrar registro' : 'Registrar candidato real'}</button><span>{workspace?.sources.length ?? 0} fuentes · {workspace?.runs.length ?? 0} ejecuciones persistidas</span></div>
    {showForm && <form className={styles.importForm} onSubmit={submit}><p className={styles.formIntro}>Registra metadatos verificables y una hipótesis editorial inicial. Todo queda pendiente de decisión humana.</p><fieldset><legend>Fuente principal</legend><SourceFields prefix="primary" /></fieldset><label className={styles.check}><input type="checkbox" checked={withSecondSource} onChange={(event) => setWithSecondSource(event.target.checked)} /> Añadir una segunda fuente para revisión</label>{withSecondSource && <fieldset><legend>Segunda fuente</legend><SourceFields prefix="secondary" /></fieldset>}<fieldset><legend>Hipótesis editorial preliminar</legend><label>Claim factual<textarea name="claim" required maxLength={500} /></label><label>Titular editorial<input name="headline" required maxLength={220} /></label><label>Resumen<textarea name="summary" required maxLength={1500} /></label><label>Por qué importa<textarea name="whyItMatters" required maxLength={1500} /></label><label>Ángulo<textarea name="angle" required maxLength={1000} /></label><label>Postura<textarea name="stance" required maxLength={1000} /></label><label>Contrargumento<textarea name="counterArgument" required maxLength={1000} /></label></fieldset><button type="submit" disabled={busy}>Crear candidato y evaluar</button></form>}
    <div className={styles.cardList}>{workspace?.runs.map((run) => <article key={run.id} className={styles.card}><p>{run.status.replaceAll('_', ' ')}</p><h3>{workspace.candidates.find((candidate) => candidate.id === run.candidateId)?.title ?? 'Evaluación en curso'}</h3><dl><div><dt>Run</dt><dd>{shortId(run.id)}</dd></div><div><dt>Identity</dt><dd>v{run.identityVersion}</dd></div><div><dt>Fuentes</dt><dd>{run.sourceItemIds.length}</dd></div></dl><ul className={styles.sourceList}>{run.sourceItemIds.map((id) => { const source = workspace.sources.find((item) => item.id === id); return source ? <li key={id}><span data-mock={source.mock}>{source.mock ? 'SIMULADO' : 'FUENTE MANUAL'}</span>{source.sourceName} · {source.verificationStatus === 'human_verified' ? 'verificada por ReviewTask' : 'pendiente de verificación'}</li> : null; })}</ul></article>)}</div></>;
}

function CandidatePanel(props: PanelProps) {
  const { workspace } = props;
  const [selectedId, setSelectedId] = useState('');
  const candidate = workspace?.candidates.find((item) => item.id === selectedId) ?? workspace?.candidates[0];
  if (!workspace?.candidates.length || !candidate) return <EmptyState text="Registra una fuente real en Radar para crear y persistir el primer candidato." />;
  const run = workspace.runs.find((item) => item.id === candidate.graphRunId);
  const policy = workspace.policyDecisions.find((item) => item.id === candidate.policyDecisionId);
  const reviewTask = workspace.pendingReviews.find((item) => item.graphRunId === candidate.graphRunId);
  const sources = workspace.sources.filter((item) => candidate.sourceItemIds.includes(item.id));

  return <>
    <div className={styles.candidateWorkspace}>
      <nav className={styles.candidateQueue} aria-label="Cola de candidatos"><p className={styles.kicker}>Cola persistida</p>{workspace.candidates.map((item) => <button type="button" key={item.id} aria-pressed={item.id === candidate.id} onClick={() => setSelectedId(item.id)}><span>{candidateStatus(item.status)}</span><strong>{item.title}</strong><small>{item.score}/100 · {new Date(item.evaluatedAt).toLocaleDateString('es')}</small></button>)}</nav>
      <article className={styles.candidateDetail}>
        <div className={styles.detailHeading}><div><p>{candidateStatus(candidate.status)} · {recommendationLabel(candidate.recommendation)}</p><h3>{candidate.title}</h3></div><div className={styles.score}>{candidate.score}<span>/100</span></div></div>
        <dl className={styles.auditGrid}><div><dt>Candidate ID</dt><dd><code>{shortId(candidate.id)}</code></dd></div><div><dt>Graph run</dt><dd><code>{shortId(candidate.graphRunId)}</code></dd></div><div><dt>IdentityVersion</dt><dd>{run ? `v${run.identityVersion}` : '—'}</dd></div><div><dt>ReviewTask</dt><dd>{reviewTask ? shortId(reviewTask.id) : 'Resuelta'}</dd></div><div><dt>Política</dt><dd>{policy?.policyVersion ?? '—'}</dd></div><div><dt>Decisión automática</dt><dd>{policy ? `${policy.code}: ${policy.reasons.join(' · ')}` : '—'}</dd></div></dl>
        <h4>Evidencia y fuentes</h4>
        <div className={styles.evidenceList}>{sources.map((source) => { const evidence = workspace.evidence.filter((item) => item.sourceItemId === source.id); return <section key={source.id}><div><span data-mock={source.mock}>{source.mock ? 'SIMULADO' : 'REAL'}</span><strong>{source.sourceName}</strong><small>{source.verificationStatus === 'human_verified' ? 'Verificada por decisión humana' : 'Pendiente de verificación humana'}</small></div><a href={source.sourceUrl} target="_blank" rel="noreferrer">{source.title}</a>{source.publishedAt && <time dateTime={source.publishedAt}>{new Date(source.publishedAt).toLocaleString('es')}</time>}{evidence.map((item) => <blockquote key={item.id}>{item.text}</blockquote>)}</section>; })}</div>
        <h4>Claims</h4><ul>{candidate.claimIds.map((id) => { const claim = workspace.claims.find((item) => item.id === id); return <li key={id}><strong>{claimStatus(claim?.status)}</strong> {claim?.text}</li>; })}</ul>
        {reviewTask && <p className={styles.decisionCallout}>Decisión humana requerida: revisa la evidencia y usa el gate siguiente para avanzar o descartar este candidato.</p>}
      </article>
    </div>
    <section className={styles.candidateDecision}><div className={styles.panelToolbar}><div><p className={styles.kicker}>Gate humano</p><h3>Revisar y decidir</h3></div></div><ReviewPanel {...props} /></section>
  </>;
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
    if (task.gateId === 'corroboration_gate') {
      if (action === 'edit_and_approve') {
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
        ok = await command('resolve_corroboration', base);
      }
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
      <div className={styles.reviewActions}>{task.availableActions.map((action) => <button key={action} type="button" disabled={busy || (action === 'request_revision' && !notes.trim()) || (task.gateId === 'corroboration_gate' && action === 'edit_and_approve' && (partialNewSource || (!completeNewSource && selectedForRun.length === 0)))} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action, task.gateId)}</button>)}</div>
    </article>;
  })}</div>;
}

function SourceFields({ prefix }: { prefix: string }) { return <div className={styles.fieldGrid}><label>Nombre de fuente<input name={`${prefix}SourceName`} required /></label><label>URL<input name={`${prefix}SourceUrl`} type="url" required /></label><label>Título<input name={`${prefix}Title`} required maxLength={300} /></label><label>Fecha publicada<input name={`${prefix}PublishedAt`} type="datetime-local" /></label><label className={styles.fullField}>Evidencia breve<textarea name={`${prefix}Evidence`} required maxLength={500} /></label><p className={styles.fullField}>La importación queda pendiente hasta que un ReviewTask registre la verificación humana.</p><label className={styles.check}><input name={`${prefix}Mock`} type="checkbox" /> Fixture/simulación visible</label></div>; }
function sourceFromForm(data: FormData, prefix: string) { const published = String(data.get(`${prefix}PublishedAt`) ?? ''); return { title: String(data.get(`${prefix}Title`)), sourceName: String(data.get(`${prefix}SourceName`)), sourceUrl: String(data.get(`${prefix}SourceUrl`)), publishedAt: published ? new Date(published).toISOString() : undefined, verificationStatus: 'manual_unverified', evidenceKind: 'paraphrase', evidenceText: String(data.get(`${prefix}Evidence`)), mock: data.get(`${prefix}Mock`) === 'on' }; }
function UnavailablePhase({ phase }: { phase: number }) { return <div className={styles.unavailable}><strong>Fuera del alcance actual</strong><p>Esta ruta pertenece a Fase {phase}. Seleccionarla no ejecuta nodos ni crea datos.</p></div>; }
function EmptyState({ text }: { text: string }) { return <div className={styles.empty}><p>{text}</p></div>; }
function commandId(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }
function shortId(value: string) { return value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value; }
function actionLabel(action: string, gateId?: string) { return ({ approve: 'Aprobar', reject: gateId === 'corroboration_gate' ? 'Descartar candidato' : 'Rechazar', request_revision: 'Pedir revisión', cancel: 'Cancelar', edit_and_approve: 'Verificar y avanzar' } as Record<string, string>)[action] ?? action; }
function candidateStatus(status: EditorialWorkspaceProjection['candidates'][number]['status']) { return ({ evaluated: 'Evaluado', needs_corroboration: 'Necesita corroboración', ready_for_note: 'Listo para nota', in_review: 'En revisión editorial', approved: 'Aprobado', rejected: 'Descartado', cancelled: 'Cancelado' } as Record<string, string>)[status] ?? status; }
function claimStatus(status?: EditorialWorkspaceProjection['claims'][number]['status']) { return ({ unsupported: 'Sin respaldo', single_source: 'Una fuente', corroborated: 'Corroborado', contested: 'Contestado' } as Record<string, string>)[status ?? ''] ?? 'Desconocido'; }
function recommendationLabel(recommendation: EditorialWorkspaceProjection['candidates'][number]['recommendation']) { return ({ advance: 'Avanzar', review: 'Revisión requerida', discard: 'Descartar' } as const)[recommendation]; }
function friendlyError(caught: unknown, fallback: string) {
  const message = caught instanceof Error ? caught.message : fallback;
  if (message.includes('active approved IdentityVersion')) return 'La identidad aún no tiene una IdentityVersion aprobada. Complétala en Identidad y configuración antes de operar.';
  if (message.includes('authorized Impulse')) return 'Selecciona un Impulso autorizado antes de abrir su operación editorial.';
  return message;
}
function attachmentName(value: string | null) { const match = value ? /filename="([^"\\/]+)"/.exec(value) : undefined; return match?.[1]; }
