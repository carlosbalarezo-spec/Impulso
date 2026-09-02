'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';
import type { ProductionWorkspaceProjection } from '@/lib/production-workflow/types';
import styles from './editorial-workspace.module.css';

type Command = (action: string, payload: Record<string, unknown>) => Promise<boolean>;
type ExportPackage = (graphRunId: string) => Promise<boolean>;
type ImportResult = (form: FormData) => Promise<boolean>;

export function ProductionPanel({ profileId, workspace, busy, command, exportPackage }: { profileId: string; workspace?: ProductionWorkspaceProjection; busy: boolean; command: Command; exportPackage: ExportPackage }) {
  const [scriptVersionId, setScriptVersionId] = useState('');
  const [targetDurationSeconds, setTargetDurationSeconds] = useState(60);
  const [fps, setFps] = useState<24 | 25 | 30 | 60>(30);
  const scripts = workspace?.approvedScripts ?? [];
  const selectedScript = scriptVersionId || scripts[0]?.id || '';
  async function start() {
    if (selectedScript) await command('start_production_run', {
      commandId: commandId('production-start'), profileId, scriptVersionId: selectedScript,
      videoSpec: { language: 'es-PE', targetDurationSeconds, durationToleranceSeconds: 3, width: 1080, height: 1920, aspectRatio: '9:16', fps, platforms: ['youtube_shorts', 'instagram_reels', 'tiktok'] },
    });
  }
  if (!scripts.length) return <div className={styles.empty}><p>Fase 5 requiere un ScriptVersion aprobado e inmutable. Aprueba primero el guion en Narrar → Verificar.</p></div>;
  return <>
    <div className={styles.panelToolbar}>
      <label>Guion aprobado<select value={selectedScript} onChange={(event) => setScriptVersionId(event.target.value)}>{scripts.map((script) => <option key={script.id} value={script.id}>v{script.version} · {script.title}</option>)}</select></label>
      <label>Duración objetivo<select value={targetDurationSeconds} onChange={(event) => setTargetDurationSeconds(Number(event.target.value))}>{[30, 45, 60, 90].map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}</select></label>
      <label>Framerate<select value={fps} onChange={(event) => setFps(Number(event.target.value) as typeof fps)}>{[24, 25, 30, 60].map((value) => <option key={value} value={value}>{value} fps</option>)}</select></label>
      <button type="button" disabled={busy} onClick={() => { void start(); }}>Crear trabajo de video</button>
    </div>
    <div className={styles.cardList}>{workspace?.packages.map((productionPackage) => {
      const run = workspace.runs.find((item) => item.id === productionPackage.graphRunId);
      const report = workspace.qaReports.find((item) => item.id === run?.latestQaReportId);
      const mediaOutput = workspace.mediaOutputs.find((item) => item.id === run?.latestMediaOutputId);
      const approved = workspace.approvedMediaVersions.find((item) => item.productionPackageId === productionPackage.id);
      const handoff = workspace.handoffs.find((item) => item.graphRunId === run?.id);
      const finalVideo = handoff?.artifacts.find((artifact) => artifact.role === 'final_video');
      const captions = handoff?.artifacts.find((artifact) => artifact.role === 'captions');
      return <article key={productionPackage.id} className={`${styles.card} ${approved ? styles.approvedCard : ''}`}>
        <p>ProductionPackage v{productionPackage.version} · {productionPackage.status.replaceAll('_', ' ')} {mediaOutput?.synthetic && <span data-mock="true">· SIMULADO / FIXTURE</span>}</p><h3>{productionPackage.title}</h3>
        <dl><div><dt>ScriptVersion</dt><dd>{shortId(productionPackage.scriptVersionId)}</dd></div><div><dt>Escenas</dt><dd>{productionPackage.storyboard.length}</dd></div><div><dt>Assets</dt><dd>{productionPackage.assets.length}</dd></div><div><dt>VideoJob</dt><dd>{run?.status.replaceAll('_', ' ')}</dd></div>{run && <><div><dt>Formato</dt><dd>{run.videoSpec.width}×{run.videoSpec.height} · {run.videoSpec.fps} fps</dd></div><div><dt>Duración</dt><dd>{run.videoSpec.targetDurationSeconds} ± {run.videoSpec.durationToleranceSeconds} s</dd></div></>}</dl>
        {run?.status === 'awaiting_media' && <button type="button" disabled={busy} onClick={() => { void exportPackage(run.id); }}>{handoff ? 'Descargar de nuevo VideoBrief v1' : 'Exportar para OpenMontage'}</button>}
        {handoff && <section><h4>Handoff OpenMontage</h4><p><strong>{handoff.status.replaceAll('_', ' ')}</strong> · commit <code>{shortId(handoff.openMontageCommitSha)}</code> · brief <code>{shortId(handoff.briefSha256)}</code></p>
          {handoff.resultManifestSha256 && <dl><div><dt>Renderer</dt><dd>{handoff.renderer}</dd></div><div><dt>Costo estimado</dt><dd>{money(handoff.estimatedCostMicros)}</dd></div><div><dt>Costo real</dt><dd>{money(handoff.actualCostMicros)}</dd></div><div><dt>QA externo</dt><dd>{handoff.qaPassed ? 'Aprobado' : 'No aprobado'}</dd></div></dl>}
          {handoff.providers?.length ? <p><strong>Proveedores/modelos:</strong> {handoff.providers.map((provider) => `${provider.capability}: ${provider.provider}${provider.model ? `/${provider.model}` : ''}`).join(' · ')}</p> : null}
          {handoff.warnings?.length ? <p><strong>Advertencias:</strong> {handoff.warnings.join(' · ')}</p> : null}
          {handoff.degradations?.length ? <p><strong>Degradaciones:</strong> {handoff.degradations.join(' · ')}</p> : null}
          {handoff.qaChecks?.length ? <ul>{handoff.qaChecks.map((check) => <li key={check.id}><strong>{check.status.toUpperCase()} · {check.id}</strong> — {check.detail}</li>)}</ul> : null}
          {finalVideo && run && <div>
            {/* SRT evidence is downloadable beside the player; browsers require WebVTT for a native track. */}
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video controls preload="metadata" width="270" aria-describedby={`captions-${finalVideo.id}`} src={artifactHref(profileId, run.id, finalVideo.id)} />
            <p id={`captions-${finalVideo.id}`}><a href={artifactHref(profileId, run.id, finalVideo.id)} download={finalVideo.fileName}>Descargar MP4 verificado</a>{captions && <> · <a href={artifactHref(profileId, run.id, captions.id)} download={captions.fileName}>Descargar subtítulos SRT verificados</a></>}</p>
          </div>}
          {handoff.artifacts.filter((artifact) => artifact.role !== 'final_video').map((artifact) => run ? <a key={artifact.id} href={artifactHref(profileId, run.id, artifact.id)} download={artifact.fileName}>{artifact.role.replaceAll('_', ' ')} · </a> : null)}
        </section>}
        <h4>Storyboard</h4><ol>{productionPackage.storyboard.map((scene) => <li key={scene.id}><strong>Escena {scene.order}</strong><p>{scene.visualDirection}</p><small>{scene.spokenCitationIds.length} citas habladas · {scene.onScreenCitationIds.length} en pantalla</small></li>)}</ol>
        <h4>Asset manifest</h4><ul>{productionPackage.assets.map((asset) => <li key={asset.id}><strong>{asset.kind}</strong> · derechos aprobados · procedencia ScriptVersion · <code>{shortId(asset.checksum)}</code></li>)}</ul>
        <p><strong>Disclosure obligatorio:</strong> {productionPackage.requiredDisclosure}</p>
        {report && <><h4>QA audiovisual de Impulso</h4><p>{report.passed ? '14/14 controles aprobados' : `${report.checks.filter((check) => check.passed).length}/14 controles aprobados`}</p><ul>{report.checks.map((check) => <li key={check.id}><strong>{check.passed ? 'OK' : 'FALLA'} · {check.id}</strong> — {check.detail}</li>)}</ul></>}
        {approved && <p><strong>ApprovedMediaVersion v{approved.version}</strong> · aprobación humana final · <code>{shortId(approved.immutableHash)}</code></p>}
      </article>;
    })}</div>
  </>;
}

export function ProductionReviewPanel({ profileId, workspace, busy, command, exportPackage, importResult }: { profileId: string; workspace?: ProductionWorkspaceProjection; busy: boolean; command: Command; exportPackage: ExportPackage; importResult: ImportResult }) {
  const pending = workspace?.pendingReviews ?? [];
  const [notes, setNotes] = useState('');
  if (!pending.length) return <div className={styles.empty}><p>No hay ReviewTasks de producción pendientes.</p></div>;
  async function resolve(task: ProductionWorkspaceProjection['pendingReviews'][number], action: string, media?: Record<string, unknown>) {
    const commandName = task.gateId === 'production_plan_approval_gate' ? 'resolve_production_plan' : task.gateId === 'final_media_approval_gate' ? 'resolve_final_media_review' : 'submit_production_media';
    const ok = await command(commandName, { commandId: commandId('production-review'), profileId, graphRunId: task.graphRunId, reviewTaskId: task.id, action, notes: notes || undefined, ...(media ? { media } : {}) });
    if (ok) setNotes('');
  }
  return <section aria-label="Revisiones de producción"><p className={styles.kicker}>Fase 5 · ReviewTasks de producción</p><div className={styles.cardList}>{pending.map((task) => {
    const run = workspace?.runs.find((item) => item.id === task.graphRunId);
    const productionPackage = workspace?.packages.find((item) => item.id === run?.packageId);
    const handoff = workspace?.handoffs.find((item) => item.graphRunId === task.graphRunId);
    return <article key={task.id} className={styles.reviewCard}><p>ReviewTask · {task.gateId}</p><h3>{task.requiredRole}</h3>
      <dl><div><dt>Run</dt><dd>{shortId(task.graphRunId)}</dd></div><div><dt>Creado</dt><dd>{new Date(task.createdAt).toLocaleString('es')}</dd></div></dl>
      {task.gateId === 'media_validation_gate' && productionPackage ? <>
        <div className={styles.reviewActions}><button type="button" disabled={busy} onClick={() => { void exportPackage(task.graphRunId); }}>{handoff ? 'Descargar de nuevo VideoBrief v1' : '1. Exportar paquete OpenMontage'}</button></div>
        {handoff && <OpenMontageImportForm busy={busy} profileId={profileId} graphRunId={task.graphRunId} reviewTaskId={task.id} onSubmit={importResult} />}
        <details><summary>Baseline/manual alternativo</summary><MediaSubmissionForm busy={busy} productionPackage={productionPackage} onSubmit={(media) => resolve(task, 'edit_and_approve', media)} /></details>
      </> : <div className={styles.reviewActions}>{task.availableActions.map((action) => <button key={action} type="button" disabled={busy} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action)}</button>)}</div>}
      <label>Notas de revisión<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} /></label>
      {task.gateId === 'media_validation_gate' && <div className={styles.reviewActions}>{task.availableActions.filter((action) => action !== 'edit_and_approve').map((action) => <button key={action} type="button" disabled={busy} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action)}</button>)}</div>}
    </article>;
  })}</div></section>;
}

function OpenMontageImportForm({ busy, profileId, graphRunId, reviewTaskId, onSubmit }: { busy: boolean; profileId: string; graphRunId: string; reviewTaskId: string; onSubmit: ImportResult }) {
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); await onSubmit(new FormData(event.currentTarget)); }
  return <form className={styles.importForm} onSubmit={submit} encType="multipart/form-data">
    <input type="hidden" name="commandId" value={commandId('openmontage-import')} /><input type="hidden" name="profileId" value={profileId} /><input type="hidden" name="graphRunId" value={graphRunId} /><input type="hidden" name="reviewTaskId" value={reviewTaskId} />
    <fieldset><legend>2. Importar resultado externo verificable</legend><p>Los nombres de los archivos deben coincidir exactamente con las rutas planas declaradas en el manifest.</p><div className={styles.fieldGrid}>
      <label>VideoResultManifest v1<input name="resultManifest" type="file" accept="application/json,.json" required /></label>
      <label>final.mp4<input name="finalVideo" type="file" accept="video/mp4,.mp4" required /></label>
      <label>captions.srt<input name="captions" type="file" accept="application/x-subrip,.srt" required /></label>
      <label>Miniatura<input name="thumbnail" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" required /></label>
      <label>Manifiesto de activos<input name="assetManifest" type="file" accept="application/json,.json" required /></label>
      <label>Reporte QA<input name="qaReport" type="file" accept="application/json,.json" required /></label>
    </div></fieldset><button type="submit" disabled={busy}>Importar, verificar y enviar a revisión</button>
  </form>;
}

function MediaSubmissionForm({ busy, productionPackage, onSubmit }: { busy: boolean; productionPackage: ProductionWorkspaceProjection['packages'][number]; onSubmit: (media: Record<string, unknown>) => Promise<void> }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    await onSubmit({ fileName: String(data.get('fileName')), mimeType: 'video/mp4', codec: 'h264', width: Number(data.get('width')), height: Number(data.get('height')), durationMs: Number(data.get('durationMs')), sizeBytes: Number(data.get('sizeBytes')), sha256: String(data.get('sha256')), transcript: String(data.get('transcript')), renderedCitationIds: [...new Set(productionPackage.storyboard.flatMap((scene) => [...scene.spokenCitationIds, ...scene.onScreenCitationIds]))], assetChecksums: productionPackage.assets.map((asset) => asset.checksum), brandTokens: productionPackage.brandTokens, disclosureText: productionPackage.requiredDisclosure, synthetic: data.get('synthetic') === 'on' });
  }
  return <form className={styles.importForm} onSubmit={submit}><fieldset><legend>Evidencia manual del resultado audiovisual</legend><div className={styles.fieldGrid}><label>Archivo<input name="fileName" defaultValue="impulso-production.mp4" required /></label><label>SHA-256<input name="sha256" required pattern="[a-fA-F0-9]{64}" /></label><label>Ancho<input name="width" type="number" min="1" defaultValue="1080" required /></label><label>Alto<input name="height" type="number" min="1" defaultValue="1920" required /></label><label>Duración (ms)<input name="durationMs" type="number" min="1" defaultValue="60000" required /></label><label>Tamaño (bytes)<input name="sizeBytes" type="number" min="1" defaultValue="8000000" required /></label><label className={styles.fullField}>Transcripción exacta<textarea name="transcript" required defaultValue={productionPackage.storyboard.map((scene) => scene.narration).join(' ')} /></label><label className={styles.check}><input name="synthetic" type="checkbox" /> Evidencia sintética visible</label></div></fieldset><button type="submit" disabled={busy}>Validar baseline manual</button></form>;
}

function artifactHref(profileId: string, graphRunId: string, artifactId: string) { return `/api/production-workflow/openmontage/artifacts/${encodeURIComponent(artifactId)}?profileId=${encodeURIComponent(profileId)}&graphRunId=${encodeURIComponent(graphRunId)}`; }
function money(micros?: number) { return micros === undefined ? '—' : new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'USD' }).format(micros / 1_000_000); }
function commandId(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }
function shortId(value?: string) { if (!value) return '—'; return value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value; }
function actionLabel(action: string) { return ({ approve: 'Aprobar', reject: 'Rechazar', cancel: 'Cancelar', edit_and_approve: 'Validar y continuar' } as Record<string, string>)[action] ?? action; }
