'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CurrentInterviewProjection, IdentityVersionRecord, ProfileSummaryProjection } from '@/lib/profile-anamnesis';
import IdentityRadialExperience from './identity-radial/identity-radial-experience';
import ModelSettingsPanel from './model-settings-panel';
import styles from './profile-shell.module.css';
import { productCsrfHeader } from './product-csrf';

interface UiState {
  ok: true;
  environment?: BrowserEnvironment;
  profiles: ProfileSummaryProjection[];
  projection?: CurrentInterviewProjection;
  versions: IdentityVersionRecord[];
}

interface BrowserEnvironment {
  label: string;
  persistence: 'memory' | 'postgres';
  interviewEngine: 'deterministic_demo_or_byok';
  serverOwnedActor: boolean;
  liveProviderValidation: boolean;
  contextLabel?: string;
}

interface UiError { ok: false; error: { code: string; message: string } }
type ApiResult = UiState | UiError;

export default function ProfileAnamnesisClient() {
  const [state, setState] = useState<UiState>({ ok: true, profiles: [], versions: [] });
  const [profileName, setProfileName] = useState('');
  const [busy, setBusy] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string; diagnostic?: string }>();
  const commandCounter = useRef(0);
  const commandNamespace = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch('/api/profile-anamnesis', { cache: 'no-store', signal });
      const result = await response.json() as ApiResult;
      if (result.ok) setState(result);
      else setMessage({ kind: 'error', text: userErrorMessage(result.error.code), diagnostic: `${result.error.code}: ${result.error.message}` });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage({
        kind: 'error',
        text: 'No se pudo conectar con el servicio local de Anamnesis. El anillo no inventará un estado mientras PostgreSQL no responda.',
        diagnostic: 'NETWORK_OR_SERVICE_UNAVAILABLE',
      });
    } finally {
      if (!signal?.aborted) {
        setBusy(false);
        setInitialLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void load(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);

  const projection = state.projection;
  const pending = projection?.pendingReview;
  const session = projection?.session;

  async function command(action: string, payload: Record<string, unknown> = {}): Promise<boolean> {
    setBusy(true);
    setMessage(undefined);
    commandCounter.current += 1;
    try {
      const response = await fetch('/api/profile-anamnesis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...productCsrfHeader() },
        body: JSON.stringify({ action, commandId: `ui-${commandNamespace}-${commandCounter.current}`, ...payload }),
      });
      const accepted = await receive(response);
      if (accepted) setMessage({ kind: 'success', text: successMessage(action, payload) });
      return accepted;
    } catch {
      setMessage({ kind: 'error', text: 'La operación no pudo completarse. El estado anterior permanece intacto.', diagnostic: 'REQUEST_FAILED' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function receive(response: Response): Promise<boolean> {
    const result = await response.json() as ApiResult;
    if (!result.ok) {
      setMessage({ kind: 'error', text: userErrorMessage(result.error.code), diagnostic: `${result.error.code}: ${result.error.message}` });
      return false;
    }
    setState(result);
    return true;
  }

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await command('create_profile', { name: profileName })) setProfileName('');
  }

  async function selectProfile(profileId: string) {
    return command('select_profile', { profileId });
  }

  async function submitAnswer(answer: string) {
    if (!projection?.pendingQuestion || !session || !pending) return false;
    return command('submit_answer', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      reviewTaskId: pending.id,
      questionId: projection.pendingQuestion.id,
      answer,
    });
  }

  async function startAnamnesis(providerDataConsent: boolean) {
    if (!projection) return false;
    return command('start_anamnesis', { profileId: projection.profile.id, providerDataConsent });
  }

  async function cancelInterview() {
    if (!projection || !session || !pending) return false;
    return command('cancel_anamnesis', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      reviewTaskId: pending.id,
    });
  }

  async function submitIdentityReview() {
    if (!projection?.draft || !session || !pending) return false;
    return command('submit_identity_review', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      draftId: projection.draft.id,
      reviewTaskId: pending.id,
    });
  }

  async function resolveReview(reviewAction: 'approve' | 'reject' | 'request_revision' | 'cancel', notes: string) {
    if (!projection || !session || !pending) return false;
    return command('resolve_identity_review', {
      profileId: projection.profile.id,
      sessionId: session.id,
      graphRunId: session.graphRunId,
      reviewTaskId: pending.id,
      reviewAction,
      notes,
    });
  }

  return (
    <main className={styles.appShell}>
      <a className="skip-link" href="#identity-workspace">Saltar a la experiencia de identidad</a>
      <header className={styles.masthead}>
        <div className={styles.brandLockup}>
          <span className={styles.brandMark} aria-hidden="true"><i /><i /></span>
          <div><p>IMPULSO · Alpha 0.3</p><h1>Live Intelligence Pilot</h1></div>
        </div>
        <div className={styles.environmentNote} aria-label="Entorno Alpha local">
          <span aria-hidden="true" />
          <div>
            <strong>{state.environment?.contextLabel ?? state.environment?.label ?? 'Verificando entorno local'}</strong>
            <small>{state.environment ? `${state.environment.label} · ${persistenceLabel(state.environment.persistence)} · gateway BYOK configurable · Anamnesis antes del ciclo editorial` : 'Comprobando persistencia…'}</small>
          </div>
        </div>
      </header>

      <section className={styles.contextBar} aria-label="Contexto y configuración">
        <ProfileSelector
          profiles={state.profiles}
          profileName={profileName}
          busy={busy}
          onNameChange={setProfileName}
          onCreate={createProfile}
          onSelect={selectProfile}
        />
        <div className={styles.settingsSurface}><ModelSettingsPanel /></div>
      </section>

      <section id="identity-workspace" className={styles.workspace} aria-busy={busy}>
        <div className={styles.srStatus} role="status" aria-live="polite">{busy ? 'Procesando…' : message?.kind === 'success' ? message.text : ''}</div>
        {message && (
          <div className={`${styles.notice} ${message.kind === 'error' ? styles.noticeError : styles.noticeSuccess}`} role={message.kind === 'error' ? 'alert' : 'status'}>
            <span>{message.text}</span>
            {message.kind === 'error' && <button type="button" className={styles.noticeAction} disabled={busy} onClick={() => { void load(); }}>Reintentar conexión</button>}
            {message.diagnostic && <details><summary>Detalle diagnóstico</summary><code>{message.diagnostic}</code></details>}
          </div>
        )}

        {initialLoading ? (
          <LoadingWorkspace />
        ) : !projection ? (
          <EmptyWorkspace />
        ) : (
          <IdentityRadialExperience
            projection={projection}
            versions={state.versions}
            busy={busy}
            liveProviderValidation={state.environment?.liveProviderValidation === true}
            onStart={startAnamnesis}
            onSubmitAnswer={submitAnswer}
            onCancelInterview={cancelInterview}
            onSubmitIdentityReview={submitIdentityReview}
            onResolveReview={resolveReview}
          />
        )}
      </section>
    </main>
  );
}

function ProfileSelector({ profiles, profileName, busy, onNameChange, onCreate, onSelect }: {
  profiles: ProfileSummaryProjection[];
  profileName: string;
  busy: boolean;
  onNameChange(value: string): void;
  onCreate(event: FormEvent<HTMLFormElement>): void;
  onSelect(profileId: string): Promise<boolean>;
}) {
  const active = profiles.find((profile) => profile.selected);
  return (
    <details className={styles.profileSelector}>
      <summary>
        <span><small>Perfil activo</small><strong>{active?.name ?? 'Selecciona un perfil'}</strong></span>
        <span>{profiles.length} {profiles.length === 1 ? 'perfil' : 'perfiles'} · cambiar contexto</span>
      </summary>
      <div className={styles.profileSelectorBody}>
        <form onSubmit={onCreate}>
          <label htmlFor="profile-name">Nuevo perfil</label>
          <div><input id="profile-name" value={profileName} onChange={(event) => onNameChange(event.target.value)} minLength={2} maxLength={120} placeholder="Nombre del perfil" required /><button type="submit" disabled={busy}>Crear</button></div>
        </form>
        <nav aria-label="Selector de perfil">
          <ul>{profiles.map((profile) => (
            <li key={profile.id}><button type="button" className={profile.selected ? styles.selectedProfile : undefined} aria-current={profile.selected ? 'page' : undefined} disabled={busy} onClick={() => { void onSelect(profile.id); }}><span>{profile.name}</span><small>{statusLabel(profile.lifecycleStatus)}</small></button></li>
          ))}</ul>
        </nav>
        <p>El selector cambia el Profile activo mediante el límite de aplicación. No forma parte del drill-down radial.</p>
      </div>
    </details>
  );
}

function LoadingWorkspace() {
  return <section className={styles.loadingWorkspace} role="status" aria-live="polite"><span aria-hidden="true" /><p>Preparando Alpha 0.3</p><h2>Restaurando identidad desde PostgreSQL…</h2><small>El anillo aparecerá únicamente después de validar el estado durable.</small></section>;
}

function EmptyWorkspace() {
  return <section className={styles.emptyWorkspace}><p>Primer contexto</p><h2>Crea un Profile para comenzar</h2><span>La Anamnesis construye identidad antes de cualquier ciclo editorial. Nada se aprueba sin ReviewTask humana.</span></section>;
}

function statusLabel(status: string): string {
  return ({ anamnesis_required: 'Anamnesis requerida', anamnesis_in_progress: 'Anamnesis en curso', identity_review: 'Revisión de identidad', eligible: 'Identidad aprobada', archived: 'Archivado' } as Record<string, string>)[status] ?? status;
}

function successMessage(action: string, payload: Record<string, unknown>): string {
  const messages: Record<string, string> = {
    create_profile: 'Perfil creado y seleccionado.', select_profile: 'Contexto de perfil actualizado.', start_anamnesis: 'Entrevista iniciada.',
    submit_answer: 'Respuesta preservada; el Graph Kernel avanzó por su vía legal.', cancel_anamnesis: 'Entrevista cancelada de forma durable.',
    submit_identity_review: 'Borrador enviado a revisión humana.', resolve_identity_review: payload.reviewAction === 'approve' ? 'Identidad aprobada y preservada de forma durable.' : 'Decisión de revisión registrada de forma durable.',
  };
  return messages[action] ?? 'Operación completada.';
}

function userErrorMessage(code: string): string {
  if (code.includes('DATABASE')) return 'PostgreSQL local no está disponible. El anillo mantiene el último estado confirmado y no fabrica progreso.';
  if (code.includes('MIGRATION')) return 'La base Alpha no coincide con las migraciones esperadas. Revisa el estado antes de continuar.';
  if (code.includes('CONCURRENCY') || code.includes('REVISION')) return 'El estado cambió en otra operación. Recarga antes de volver a decidir.';
  if (code.includes('REVIEW')) return 'La tarea de revisión ya no acepta esa acción. Recarga para consultar su estado durable.';
  if (code.includes('MODEL') || code.includes('PROVIDER')) return 'El proveedor no pudo completar la operación. La identidad no avanzó de forma automática.';
  if (code === 'AUTHENTICATED_ACTOR_REQUIRED') return 'El actor local de Alpha 0.3 no está configurado en el servidor.';
  return 'La solicitud fue rechazada de forma segura. Tu progreso anterior permanece guardado.';
}

function persistenceLabel(persistence: BrowserEnvironment['persistence'] | undefined): string {
  if (persistence === 'postgres') return 'PostgreSQL durable';
  if (persistence === 'memory') return 'Memoria temporal';
  return 'Persistencia en verificación';
}
