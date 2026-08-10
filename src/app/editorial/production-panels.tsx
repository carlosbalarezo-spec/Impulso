'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';
import type { ProductionWorkspaceProjection } from '@/lib/production-workflow/types';
import styles from './editorial-workspace.module.css';

type Command = (action: string, payload: Record<string, unknown>) => Promise<boolean>;

export function ProductionPanel({ profileId, workspace, busy, command }: { profileId: string; workspace?: ProductionWorkspaceProjection; busy: boolean; command: Command }) {
  const [scriptVersionId, setScriptVersionId] = useState('');
  const scripts = workspace?.approvedScripts ?? [];
  const selectedScript = scriptVersionId || scripts[0]?.id || '';
  async function start() {
    if (selectedScript) await command('start_production_run', { commandId: commandId('production-start'), profileId, scriptVersionId: selectedScript });
  }
  if (!scripts.length) return <div className={styles.empty}><p>Fase 5 requiere un ScriptVersion aprobado e inmutable. Aprueba primero el guion en Narrar → Verificar.</p></div>;
  return <>
    <div className={styles.panelToolbar}>
      <label>Guion aprobado<select value={selectedScript} onChange={(event) => setScriptVersionId(event.target.value)}>{scripts.map((script) => <option key={script.id} value={script.id}>v{script.version} · {script.title}</option>)}</select></label>
      <button type="button" disabled={busy} onClick={() => { void start(); }}>Crear paquete de producción</button>
    </div>
    <div className={styles.cardList}>{workspace?.packages.map((productionPackage) => {
      const run = workspace.runs.find((item) => item.id === productionPackage.graphRunId);
      const report = workspace.qaReports.find((item) => item.id === run?.latestQaReportId);
      const mediaOutput = workspace.mediaOutputs.find((item) => item.id === run?.latestMediaOutputId);
      const approved = workspace.approvedMediaVersions.find((item) => item.productionPackageId === productionPackage.id);
      return <article key={productionPackage.id} className={`${styles.card} ${approved ? styles.approvedCard : ''}`}>
        <p>ProductionPackage v{productionPackage.version} · {productionPackage.status.replaceAll('_', ' ')} {mediaOutput?.synthetic && <span data-mock="true">· SIMULADO</span>}</p><h3>{productionPackage.title}</h3>
        <dl><div><dt>ScriptVersion</dt><dd>{shortId(productionPackage.scriptVersionId)}</dd></div><div><dt>Escenas</dt><dd>{productionPackage.storyboard.length}</dd></div><div><dt>Assets</dt><dd>{productionPackage.assets.length}</dd></div><div><dt>Run</dt><dd>{run?.status.replaceAll('_', ' ')}</dd></div></dl>
        <h4>Storyboard</h4><ol>{productionPackage.storyboard.map((scene) => <li key={scene.id}><strong>Escena {scene.order}</strong><p>{scene.visualDirection}</p><small>{scene.spokenCitationIds.length} citas habladas · {scene.onScreenCitationIds.length} en pantalla</small></li>)}</ol>
        <h4>Asset manifest</h4><ul>{productionPackage.assets.map((asset) => <li key={asset.id}><strong>{asset.kind}</strong> · derechos aprobados · procedencia ScriptVersion · <code>{shortId(asset.checksum)}</code></li>)}</ul>
        <p><strong>Disclosure obligatorio:</strong> {productionPackage.requiredDisclosure}</p>
        {report && <><h4>QA audiovisual</h4><p>{report.passed ? '14/14 controles aprobados' : `${report.checks.filter((check) => check.passed).length}/14 controles aprobados`}</p><ul>{report.checks.map((check) => <li key={check.id}><strong>{check.passed ? 'OK' : 'FALLA'} · {check.id}</strong> — {check.detail}</li>)}</ul></>}
        {approved && <p><strong>ApprovedMediaVersion v{approved.version}</strong> · aprobación humana final · <code>{shortId(approved.immutableHash)}</code></p>}
      </article>;
    })}</div>
  </>;
}

export function ProductionReviewPanel({ profileId, workspace, busy, command }: { profileId: string; workspace?: ProductionWorkspaceProjection; busy: boolean; command: Command }) {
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
    return <article key={task.id} className={styles.reviewCard}><p>ReviewTask · {task.gateId}</p><h3>{task.requiredRole}</h3>
      <dl><div><dt>Run</dt><dd>{shortId(task.graphRunId)}</dd></div><div><dt>Creado</dt><dd>{new Date(task.createdAt).toLocaleString('es')}</dd></div></dl>
      {task.gateId === 'media_validation_gate' && productionPackage ? <MediaSubmissionForm busy={busy} productionPackage={productionPackage} onSubmit={(media) => resolve(task, 'edit_and_approve', media)} /> : <div className={styles.reviewActions}>{task.availableActions.map((action) => <button key={action} type="button" disabled={busy} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action)}</button>)}</div>}
      <label>Notas de revisión<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} /></label>
      {task.gateId === 'media_validation_gate' && <div className={styles.reviewActions}>{task.availableActions.filter((action) => action !== 'edit_and_approve').map((action) => <button key={action} type="button" disabled={busy} data-action={action} onClick={() => { void resolve(task, action); }}>{actionLabel(action)}</button>)}</div>}
    </article>;
  })}</div></section>;
}

function MediaSubmissionForm({ busy, productionPackage, onSubmit }: { busy: boolean; productionPackage: ProductionWorkspaceProjection['packages'][number]; onSubmit: (media: Record<string, unknown>) => Promise<void> }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    await onSubmit({ fileName: String(data.get('fileName')), mimeType: 'video/mp4', codec: 'h264', width: Number(data.get('width')), height: Number(data.get('height')), durationMs: Number(data.get('durationMs')), sizeBytes: Number(data.get('sizeBytes')), sha256: String(data.get('sha256')), transcript: String(data.get('transcript')), renderedCitationIds: [...new Set(productionPackage.storyboard.flatMap((scene) => [...scene.spokenCitationIds, ...scene.onScreenCitationIds]))], assetChecksums: productionPackage.assets.map((asset) => asset.checksum), brandTokens: productionPackage.brandTokens, disclosureText: productionPackage.requiredDisclosure, synthetic: data.get('synthetic') === 'on' });
  }
  return <form className={styles.importForm} onSubmit={submit}><fieldset><legend>Evidencia del resultado audiovisual</legend><div className={styles.fieldGrid}><label>Archivo<input name="fileName" defaultValue="impulso-production.mp4" required /></label><label>SHA-256<input name="sha256" required pattern="[a-fA-F0-9]{64}" /></label><label>Ancho<input name="width" type="number" min="1" defaultValue="1080" required /></label><label>Alto<input name="height" type="number" min="1" defaultValue="1920" required /></label><label>Duración (ms)<input name="durationMs" type="number" min="1" defaultValue="45000" required /></label><label>Tamaño (bytes)<input name="sizeBytes" type="number" min="1" defaultValue="8000000" required /></label><label className={styles.fullField}>Transcripción exacta<textarea name="transcript" required defaultValue={productionPackage.storyboard.map((scene) => scene.narration).join(' ')} /></label><label className={styles.check}><input name="synthetic" type="checkbox" /> Evidencia sintética visible</label></div></fieldset><button type="submit" disabled={busy}>Validar resultado audiovisual</button></form>;
}

function commandId(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }
function shortId(value?: string) { if (!value) return '—'; return value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value; }
function actionLabel(action: string) { return ({ approve: 'Aprobar', reject: 'Rechazar', cancel: 'Cancelar', edit_and_approve: 'Validar y continuar' } as Record<string, string>)[action] ?? action; }
