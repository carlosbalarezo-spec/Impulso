'use client';

import { useEffect, useState } from 'react';
import type { EditorialPackage } from '@/lib/db';
import type {
  AssetTask,
  PipelineState,
  QACheckResult,
  VideoProjectManifest,
  VideoProjectRecord,
  VideoScene,
} from '@/lib/video/types';

interface VideoProductionPanelProps {
  editorialPackages: EditorialPackage[];
  notify: (type: 'success' | 'error', text: string) => void;
}

interface ConfigurationHealth {
  status: 'ready' | 'configuration_required';
  checks: Array<{
    name: string;
    status: 'ready' | 'disabled' | 'configuration_required' | 'unsupported';
    message: string;
  }>;
}

const NORMAL_PIPELINE: PipelineState[] = [
  'editorial_ready',
  'manifest_draft',
  'manifest_review',
  'approved_for_production',
  'asset_planning',
  'awaiting_external_assets',
  'assets_ready',
  'composing',
  'rendering',
  'automated_qa',
  'human_review',
  'approved',
  'exported',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pipelineProgress(state: PipelineState): number {
  const index = NORMAL_PIPELINE.indexOf(state);
  if (index === -1) return 0;
  return Math.round((index / (NORMAL_PIPELINE.length - 1)) * 100);
}

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (['completed', 'passed', 'approved', 'exported', 'ready'].includes(status)) return 'success';
  if (['failed', 'rejected', 'qa_failed', 'render_failed', 'composition_failed'].includes(status)) return 'danger';
  if (['manual_action_required', 'configuration_required', 'warning', 'needs_human_review'].includes(status)) return 'warning';
  return 'neutral';
}

function selectedEngine(scene: VideoScene): string {
  if (scene.assetTasks.some((task) => task.type === 'hyperframes_composition')) return 'HyperFrames';
  if (scene.visualType === 'real_footage') return 'FFmpeg / footage adapter';
  return 'Remotion';
}

export default function VideoProductionPanel({
  editorialPackages,
  notify,
}: VideoProductionPanelProps) {
  const [credential, setCredential] = useState('');
  const [projects, setProjects] = useState<VideoProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [draftManifest, setDraftManifest] = useState<VideoProjectManifest | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [health, setHealth] = useState<ConfigurationHealth | null>(null);
  const [busyAction, setBusyAction] = useState('');
  const [packageId, setPackageId] = useState('');
  const [duration, setDuration] = useState<30 | 60 | 90>(30);
  const [budget, setBudget] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [manualTaskId, setManualTaskId] = useState('');
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [manualLicense, setManualLicense] = useState('');
  const [manualDisclosure, setManualDisclosure] = useState(false);

  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null;
  const selectedScene = draftManifest?.scenes.find((scene) => scene.id === selectedSceneId) ?? null;
  const approvedPackages = editorialPackages.filter((pkg) => pkg.status === 'approved');
  const effectivePackageId = packageId || approvedPackages[0]?.id || '';
  const allTasks = selectedProject?.manifest.scenes.flatMap((scene) => scene.assetTasks) ?? [];
  const failedTasks = allTasks.filter((task) => task.status === 'failed');
  const manualTasks = allTasks.filter((task) => task.status === 'manual_action_required');
  const latestRender = selectedProject?.renderJobs.at(-1);
  const latestQA = selectedProject?.qaReports.at(-1);

  useEffect(() => {
    void fetch('/api/video-configuration')
      .then((response) => response.json() as Promise<unknown>)
      .then((value) => {
        if (isRecord(value) && value.success === true && isRecord(value.health)) {
          setHealth(value.health as unknown as ConfigurationHealth);
        }
      })
      .catch(() => setHealth(null));
  }, []);

  const blockers = (() => {
    if (!selectedProject) return [];
    const values: string[] = [];
    if (selectedProject.lastError) values.push(`${selectedProject.lastError.code}: ${selectedProject.lastError.message}`);
    if (failedTasks.length > 0) values.push(`${failedTasks.length} tarea(s) fallida(s)`);
    if (manualTasks.length > 0) values.push(`${manualTasks.length} acción(es) manual(es) pendiente(s)`);
    const safetyFlags = selectedProject.manifest.scenes.flatMap((scene) => scene.safetyFlags);
    if (safetyFlags.length > 0) values.push(`${safetyFlags.length} bandera(s) de seguridad sin resolver`);
    if (selectedProject.pipelineState.includes('failed')) values.push(`Pipeline detenido en ${selectedProject.pipelineState}`);
    return values;
  })();

  const apiFetch = async (path: string, init: RequestInit = {}): Promise<Record<string, unknown>> => {
    if (!credential.trim()) throw new Error('Ingresa una credencial de producción para continuar.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${credential.trim()}`);
    const response = await fetch(path, { ...init, headers });
    const data = await response.json() as unknown;
    if (!isRecord(data)) throw new Error('La API devolvió una respuesta inválida.');
    if (!response.ok || data.success !== true) {
      throw new Error(typeof data.error === 'string' ? data.error : `Error HTTP ${response.status}`);
    }
    return data;
  };

  const acceptProject = (project: VideoProjectRecord): void => {
    setProjects((current) => {
      const exists = current.some((item) => item.id === project.id);
      return exists
        ? current.map((item) => item.id === project.id ? project : item)
        : [project, ...current];
    });
    setSelectedProjectId(project.id);
    setDraftManifest(structuredClone(project.manifest));
    setSelectedSceneId(project.manifest.scenes[0]?.id ?? '');
  };

  const selectProject = (project: VideoProjectRecord): void => {
    setSelectedProjectId(project.id);
    setDraftManifest(structuredClone(project.manifest));
    setSelectedSceneId(project.manifest.scenes[0]?.id ?? '');
  };

  const loadProjects = async (): Promise<void> => {
    setBusyAction('load');
    try {
      const data = await apiFetch('/api/video-projects');
      const loaded = Array.isArray(data.projects) ? data.projects as VideoProjectRecord[] : [];
      setProjects(loaded);
      const target = loaded.find((project) => project.id === selectedProjectId) ?? loaded[0];
      if (target) selectProject(target);
      else {
        setSelectedProjectId('');
        setDraftManifest(null);
        setSelectedSceneId('');
      }
      notify('success', `${loaded.length} proyecto(s) de video cargado(s).`);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudieron cargar los proyectos.');
    } finally {
      setBusyAction('');
    }
  };

  const createProject = async (): Promise<void> => {
    if (!effectivePackageId) {
      notify('error', 'Selecciona un paquete editorial aprobado.');
      return;
    }
    setBusyAction('create');
    try {
      const parsedBudget = budget.trim() ? Number(budget) : undefined;
      if (parsedBudget !== undefined && (!Number.isFinite(parsedBudget) || parsedBudget <= 0)) {
        throw new Error('El presupuesto debe ser un número positivo.');
      }
      const data = await apiFetch('/api/video-projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          editorialPackageId: effectivePackageId,
          duration,
          budget: parsedBudget ? { currency: 'USD', maximumAmount: parsedBudget } : undefined,
        }),
      });
      acceptProject(data.project as VideoProjectRecord);
      notify('success', 'Proyecto creado y manifiesto listo para revisión.');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudo crear el proyecto.');
    } finally {
      setBusyAction('');
    }
  };

  const projectAction = async (
    action: string,
    endpoint: string,
    body: Record<string, unknown>,
  ): Promise<void> => {
    if (!selectedProject) return;
    setBusyAction(action);
    try {
      const data = await apiFetch(`/api/video-projects/${selectedProject.id}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (isRecord(data.project)) acceptProject(data.project as unknown as VideoProjectRecord);
      notify('success', `Acción completada: ${action}.`);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : `Falló la acción ${action}.`);
    } finally {
      setBusyAction('');
    }
  };

  const saveManifest = async (): Promise<void> => {
    if (!selectedProject || !draftManifest) return;
    setBusyAction('manifest');
    try {
      const nextManifest: VideoProjectManifest = {
        ...structuredClone(draftManifest),
        version: selectedProject.manifest.version + 1,
        updatedAt: new Date().toISOString(),
      };
      const data = await apiFetch(`/api/video-projects/${selectedProject.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: selectedProject.revision, manifest: nextManifest }),
      });
      acceptProject(data.project as VideoProjectRecord);
      notify('success', `Manifiesto v${nextManifest.version} guardado para revisión.`);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudo guardar el manifiesto.');
    } finally {
      setBusyAction('');
    }
  };

  const updateScene = (updater: (scene: VideoScene) => VideoScene): void => {
    if (!draftManifest || !selectedSceneId) return;
    setDraftManifest({
      ...draftManifest,
      scenes: draftManifest.scenes.map((scene) =>
        scene.id === selectedSceneId ? updater(scene) : scene,
      ),
    });
  };

  const taskAction = async (task: AssetTask, action: 'run' | 'retry' | 'cancel'): Promise<void> => {
    if (!selectedProject) return;
    await projectAction(
      `${action}:${task.id}`,
      `/assets/${task.id}/${action}`,
      action === 'cancel' ? {} : { expectedRevision: selectedProject.revision },
    );
  };

  const importManualAsset = async (): Promise<void> => {
    if (!selectedProject || !manualTaskId || !manualFile) {
      notify('error', 'Selecciona una tarea y un archivo para importar.');
      return;
    }
    const task = allTasks.find((item) => item.id === manualTaskId);
    if (!task) return;
    const scene = selectedProject.manifest.scenes.find((item) => item.id === task.sceneId);
    if (!scene) return;
    setBusyAction('manual-import');
    try {
      const form = new FormData();
      form.set('file', manualFile);
      form.set('sceneId', scene.id);
      form.set('expectedRevision', String(selectedProject.revision));
      form.set('license', manualLicense);
      form.set('syntheticDisclosureConfirmed', String(manualDisclosure));
      const data = await apiFetch(
        `/api/video-projects/${selectedProject.id}/assets/${task.id}/import`,
        { method: 'POST', body: form },
      );
      acceptProject(data.project as VideoProjectRecord);
      setManualFile(null);
      setManualLicense('');
      setManualDisclosure(false);
      notify('success', 'Clip importado, validado y asociado a la tarea.');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudo importar el clip.');
    } finally {
      setBusyAction('');
    }
  };

  const renderOrQAAction = async (
    kind: 'preview' | 'final' | 'qa' | 'approve' | 'reject' | 'export',
  ): Promise<void> => {
    if (!selectedProject) return;
    const endpoints = {
      preview: '/render/preview',
      final: '/render/final',
      qa: '/qa/run',
      approve: '/approve',
      reject: '/reject',
      export: '/export',
    } as const;
    await projectAction(kind, endpoints[kind], {
      expectedRevision: selectedProject.revision,
      notes: ['approve', 'reject'].includes(kind) ? reviewNotes : undefined,
    });
  };

  const downloadApprovedExport = async (): Promise<void> => {
    if (!selectedProject) return;
    const exportRecord = selectedProject.exports.at(-1);
    if (!exportRecord || selectedProject.pipelineState !== 'exported') {
      notify('error', 'No existe un export aprobado disponible.');
      return;
    }
    setBusyAction('download');
    try {
      if (!credential.trim()) throw new Error('Ingresa una credencial de producción para continuar.');
      const response = await fetch(
        `/api/video-projects/${selectedProject.id}/artifacts/${exportRecord.artifactId}/download`,
        { headers: { Authorization: `Bearer ${credential.trim()}` } },
      );
      if (!response.ok) {
        const value = await response.json().catch(() => null) as unknown;
        throw new Error(
          isRecord(value) && typeof value.error === 'string'
            ? value.error
            : `Error HTTP ${response.status}`,
        );
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = exportRecord.filename;
      anchor.click();
      URL.revokeObjectURL(objectUrl);
      notify('success', 'Export aprobado descargado con verificación de integridad.');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudo descargar el export.');
    } finally {
      setBusyAction('');
    }
  };

  return (
    <section className="video-workspace">
      <div className="header-actions video-header">
        <div>
          <h1 className="section-title">Producción de Video</h1>
          <p className="video-muted">Orquestación auditable desde el paquete editorial hasta el export aprobado.</p>
        </div>
        <div className="video-auth-box">
          <label htmlFor="video-credential">Credencial de producción</label>
          <div className="video-inline-actions">
            <input
              id="video-credential"
              className="form-input"
              type="password"
              autoComplete="off"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              placeholder="Se conserva sólo durante esta sesión"
            />
            <button className="btn" type="button" onClick={() => void loadProjects()} disabled={busyAction === 'load'}>
              {busyAction === 'load' ? 'Conectando…' : 'Conectar'}
            </button>
          </div>
        </div>
      </div>

      <div className="video-health-grid">
        {(health?.checks ?? []).map((check) => (
          <div className="video-health-item" key={check.name}>
            <span className={`video-status ${statusTone(check.status)}`}>{check.status}</span>
            <strong>{check.name.replaceAll('_', ' ')}</strong>
            <small>{check.message}</small>
          </div>
        ))}
      </div>

      <div className="glass-panel video-create-panel">
        <div>
          <h2>Nuevo proyecto</h2>
          <p className="video-muted">Sólo aparecen paquetes con aprobación editorial explícita.</p>
        </div>
        <select className="form-select" value={effectivePackageId} onChange={(event) => setPackageId(event.target.value)}>
          <option value="">Selecciona un paquete aprobado</option>
          {approvedPackages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.id}</option>)}
        </select>
        <select className="form-select" value={duration} onChange={(event) => setDuration(Number(event.target.value) as 30 | 60 | 90)}>
          <option value={30}>30 segundos</option>
          <option value={60}>60 segundos</option>
          <option value={90}>90 segundos</option>
        </select>
        <input className="form-input" type="number" min="0" step="0.01" placeholder="Presupuesto USD (opcional)" value={budget} onChange={(event) => setBudget(event.target.value)} />
        <button className="btn" type="button" disabled={busyAction === 'create' || approvedPackages.length === 0} onClick={() => void createProject()}>
          Crear manifiesto
        </button>
      </div>

      {approvedPackages.length === 0 && (
        <div className="video-empty">No hay paquetes editoriales aprobados disponibles para producción.</div>
      )}

      <div className="video-project-layout">
        <aside className="glass-panel video-project-list">
          <h2>Proyectos</h2>
          {projects.length === 0 ? (
            <p className="video-muted">Conecta una credencial para cargar proyectos.</p>
          ) : projects.map((project) => (
            <button
              type="button"
              key={project.id}
              className={`video-project-button ${selectedProjectId === project.id ? 'active' : ''}`}
              onClick={() => selectProject(project)}
            >
              <strong>{project.manifest.title}</strong>
              <span>{project.id}</span>
              <span className={`video-status ${statusTone(project.pipelineState)}`}>{project.pipelineState}</span>
            </button>
          ))}
        </aside>

        <div className="video-main-column">
          {!selectedProject || !draftManifest ? (
            <div className="glass-panel video-empty">Selecciona un proyecto para abrir su espacio de producción.</div>
          ) : (
            <>
              <div className="video-overview-grid">
                <div className="glass-panel video-stat-card">
                  <span>Etapa actual</span>
                  <strong>{selectedProject.pipelineState}</strong>
                  <div className="video-progress"><span style={{ width: `${pipelineProgress(selectedProject.pipelineState)}%` }} /></div>
                  <small>{pipelineProgress(selectedProject.pipelineState)}% del flujo nominal</small>
                </div>
                <div className="glass-panel video-stat-card">
                  <span>Bloqueadores</span>
                  <strong>{blockers.length}</strong>
                  <small>{blockers[0] ?? 'Sin bloqueadores detectados'}</small>
                </div>
                <div className="glass-panel video-stat-card">
                  <span>Tareas / acciones humanas</span>
                  <strong>{failedTasks.length} / {manualTasks.length}</strong>
                  <small>fallidas / manuales</small>
                </div>
                <div className="glass-panel video-stat-card">
                  <span>Render y QA</span>
                  <strong>{latestRender?.status ?? 'sin render'}</strong>
                  <small>{latestQA?.status ?? 'QA no ejecutado'}</small>
                </div>
              </div>

              {blockers.length > 0 && (
                <div className="glass-panel video-blockers">
                  <strong>Bloqueadores visibles</strong>
                  <ul>{blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
                </div>
              )}

              <div className="glass-panel video-control-panel">
                <div>
                  <h2>Controles de pipeline</h2>
                  <p className="video-muted">Revisión optimista: v{selectedProject.manifest.version}, revisión {selectedProject.revision}.</p>
                </div>
                <div className="video-inline-actions wrap">
                  <button className="btn btn-secondary" type="button" onClick={() => void projectAction('validar', '/manifest/validate', {})}>Validar</button>
                  <button className="btn" type="button" disabled={selectedProject.pipelineState !== 'manifest_review'} onClick={() => void projectAction('aprobar producción', '/approve-production', { expectedRevision: selectedProject.revision })}>Aprobar producción</button>
                  <button className="btn" type="button" disabled={selectedProject.pipelineState !== 'approved_for_production'} onClick={() => void projectAction('planificar assets', '/assets/plan', { expectedRevision: selectedProject.revision })}>Planificar assets</button>
                  <button className="btn btn-secondary" type="button" disabled={!['asset_planning', 'assets_ready', 'qa_failed', 'human_review', 'render_failed'].includes(selectedProject.pipelineState)} onClick={() => void renderOrQAAction('preview')}>Preview</button>
                  <button className="btn btn-secondary" type="button" disabled={!['asset_planning', 'assets_ready', 'qa_failed', 'human_review', 'render_failed'].includes(selectedProject.pipelineState)} onClick={() => void renderOrQAAction('final')}>Render final</button>
                  <button className="btn btn-secondary" type="button" disabled={selectedProject.pipelineState !== 'automated_qa'} onClick={() => void renderOrQAAction('qa')}>Ejecutar QA</button>
                </div>
              </div>

              <div className="video-editor-grid">
                <div className="glass-panel video-scene-list">
                  <div className="video-panel-heading">
                    <div><h2>Escenas</h2><p className="video-muted">Guion y manifiesto son autoritativos.</p></div>
                    <button className="btn" type="button" disabled={busyAction === 'manifest'} onClick={() => void saveManifest()}>Guardar nueva versión</button>
                  </div>
                  <div className="video-scene-tabs">
                    {draftManifest.scenes.map((scene) => (
                      <button type="button" key={scene.id} className={scene.id === selectedSceneId ? 'active' : ''} onClick={() => setSelectedSceneId(scene.id)}>
                        {scene.order}. {scene.purpose}
                      </button>
                    ))}
                  </div>
                  {selectedScene && (
                    <div className="video-scene-form">
                      <div className="video-form-row">
                        <label>Duración<input className="form-input" type="number" min="0.1" step="0.1" value={selectedScene.durationSeconds} onChange={(event) => updateScene((scene) => ({ ...scene, durationSeconds: Number(event.target.value) }))} /></label>
                        <label>Tipo visual<select className="form-select" value={selectedScene.visualType} onChange={(event) => updateScene((scene) => ({ ...scene, visualType: event.target.value as VideoScene['visualType'] }))}>
                          {['ai_generated_video', 'real_footage', 'image', 'motion_graphics', 'data_visualization', 'talking_head', 'mixed'].map((value) => <option key={value}>{value}</option>)}
                        </select></label>
                        <label>Motor<input className="form-input" value={selectedEngine(selectedScene)} readOnly /></label>
                      </div>
                      <label>Narración<textarea className="form-textarea" rows={5} value={selectedScene.narrationText} onChange={(event) => updateScene((scene) => ({ ...scene, narrationText: event.target.value }))} /></label>
                      <label>Texto en pantalla<textarea className="form-textarea" rows={3} value={selectedScene.onScreenText.join('\n')} onChange={(event) => updateScene((scene) => ({ ...scene, onScreenText: event.target.value.split('\n').filter(Boolean) }))} /></label>
                      <div className="video-scene-meta">
                        <span>Fuentes: {selectedScene.sourceIds.join(', ') || 'ninguna'}</span>
                        <span>Assets: {selectedScene.assetTasks.length}</span>
                        <span>Safety: {selectedScene.safetyFlags.join(', ') || 'sin banderas'}</span>
                      </div>
                      <div className="video-phone-preview">
                        <small>PREVIEW ESTRUCTURAL · {selectedScene.id}</small>
                        <strong>{selectedScene.onScreenText[0] ?? draftManifest.title}</strong>
                        <p>{selectedScene.narrationText}</p>
                        <span>{draftManifest.sources.find((source) => selectedScene.sourceIds.includes(source.id))?.overlayCitation}</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="glass-panel video-asset-panel">
                  <h2>Cola de assets</h2>
                  <div className="video-task-list">
                    {allTasks.map((task) => (
                      <div className="video-task" key={task.id}>
                        <div><strong>{task.type}</strong><small>{task.id} · reintentos {task.retryCount}</small></div>
                        <span className={`video-status ${statusTone(task.status)}`}>{task.status}</span>
                        <div className="video-inline-actions">
                          {task.status === 'ready' && <button type="button" className="video-mini-button" onClick={() => void taskAction(task, 'run')}>Ejecutar</button>}
                          {['failed', 'cancelled'].includes(task.status) && <button type="button" className="video-mini-button" onClick={() => void taskAction(task, 'retry')}>Reintentar</button>}
                          {task.status === 'running' && <button type="button" className="video-mini-button danger" onClick={() => void taskAction(task, 'cancel')}>Cancelar</button>}
                          {task.status === 'manual_action_required' && <button type="button" className="video-mini-button" onClick={() => setManualTaskId(task.id)}>Importar</button>}
                        </div>
                      </div>
                    ))}
                  </div>
                  {manualTaskId && (
                    <div className="video-manual-import">
                      <strong>Importación manual: {manualTaskId}</strong>
                      <input className="form-input" type="file" accept="video/*" onChange={(event) => setManualFile(event.target.files?.[0] ?? null)} />
                      <input className="form-input" value={manualLicense} onChange={(event) => setManualLicense(event.target.value)} placeholder="Licencia o declaración de derechos" />
                      <label className="video-check"><input type="checkbox" checked={manualDisclosure} onChange={(event) => setManualDisclosure(event.target.checked)} /> Confirmo el disclosure de contenido sintético.</label>
                      <button className="btn" type="button" onClick={() => void importManualAsset()}>Validar e importar</button>
                    </div>
                  )}
                </div>
              </div>

              <div className="video-bottom-grid">
                <div className="glass-panel video-qa-panel">
                  <h2>QA por control</h2>
                  {!latestQA ? <p className="video-muted">Aún no existe un reporte QA.</p> : latestQA.checks.map((check: QACheckResult) => (
                    <div className="video-qa-check" key={check.name}>
                      <span className={`video-status ${statusTone(check.status)}`}>{check.status}</span>
                      <div><strong>{check.name.replaceAll('_', ' ')}</strong><small>{check.message}</small></div>
                    </div>
                  ))}
                </div>
                <div className="glass-panel video-approval-panel">
                  <h2>Aprobación humana</h2>
                  <p className="video-muted">El export sólo se habilita tras QA y aprobación explícita vinculada al checksum.</p>
                  <textarea className="form-textarea" rows={4} value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} placeholder="Notas de revisión obligatorias" />
                  <div className="video-inline-actions wrap">
                    <button className="btn" type="button" disabled={selectedProject.pipelineState !== 'human_review' || !reviewNotes.trim()} onClick={() => void renderOrQAAction('approve')}>Aprobar render</button>
                    <button className="btn btn-secondary" type="button" disabled={selectedProject.pipelineState !== 'human_review' || !reviewNotes.trim()} onClick={() => void renderOrQAAction('reject')}>Rechazar render</button>
                    <button className="btn btn-secondary" type="button" disabled={selectedProject.pipelineState !== 'approved'} onClick={() => void renderOrQAAction('export')}>Registrar export</button>
                    <button className="btn btn-secondary" type="button" disabled={selectedProject.pipelineState !== 'exported' || busyAction === 'download'} onClick={() => void downloadApprovedExport()}>Descargar aprobado</button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
