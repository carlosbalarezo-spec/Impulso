'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { AuthenticatedUser, FilePolicy, ImpulseCatalogCard } from '@/lib/product-entry';
import { connectLocalDirectory, localDirectorySupported, revalidateLocalDirectory } from './local-directory';
import { GoogleDriveFileAdapter } from './drive-adapter';
import styles from './product-entry.module.css';

interface EntryConfiguration {
  ok: boolean;
  authenticated: boolean;
  user?: AuthenticatedUser;
  csrfToken: string;
  providers: {
    localUat: { available: boolean; mode: 'EMULADO' };
    firebase: { configured: boolean; mode: 'REAL' | 'NO_CONFIGURADO'; publicConfig?: { apiKey: string; authDomain: string; projectId: string; appId: string } };
    drive: { configured: boolean; mode: 'REAL' | 'NO_CONFIGURADO'; clientId?: string; scope: string };
  };
}

export default function ProductEntryClient() {
  const router = useRouter();
  const [configuration, setConfiguration] = useState<EntryConfiguration>();
  const [impulses, setImpulses] = useState<ImpulseCatalogCard[]>([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string>();
  const [showCreate, setShowCreate] = useState(false);
  const driveAdapters = useRef(new Map<string, GoogleDriveFileAdapter>());

  const loadCatalog = useCallback(async () => {
    const response = await fetch('/api/product/catalog', { cache: 'no-store' });
    const body = await response.json() as { ok: boolean; impulses?: ImpulseCatalogCard[]; error?: { message: string } };
    if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'No se pudo abrir Mis Impulsos.');
    setImpulses(body.impulses ?? []);
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/product/auth/config', { cache: 'no-store' });
      const body = await response.json() as EntryConfiguration;
      if (!response.ok || !body.ok) throw new Error('La puerta de producto no está disponible.');
      setConfiguration(body);
      if (body.authenticated) await loadCatalog();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'La entrada no pudo cargarse.'); }
    finally { setBusy(false); }
  }, [loadCatalog]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function login(provider: 'local-uat' | 'firebase', idToken?: string) {
    if (!configuration) return;
    setBusy(true); setMessage(undefined);
    try {
      const response = await fetch('/api/product/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-impulso-csrf': configuration.csrfToken }, body: JSON.stringify({ provider, idToken }),
      });
      const body = await response.json() as { ok: boolean; error?: { message: string } };
      if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'No se pudo iniciar sesión.');
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo iniciar sesión.'); setBusy(false); }
  }

  async function firebaseLogin(method: 'google' | 'email', email?: string, password?: string) {
    const publicConfig = configuration?.providers.firebase.publicConfig;
    if (!publicConfig) { setMessage('Firebase Authentication: NO CONFIGURADO.'); return; }
    setBusy(true); setMessage(undefined);
    try {
      const [{ initializeApp, getApps }, { getAuth, GoogleAuthProvider, signInWithEmailAndPassword, signInWithPopup }] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
      const auth = getAuth(getApps()[0] ?? initializeApp(publicConfig));
      const credential = method === 'google' ? await signInWithPopup(auth, new GoogleAuthProvider()) : await signInWithEmailAndPassword(auth, email ?? '', password ?? '');
      await login('firebase', await credential.user.getIdToken());
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Firebase rechazó la autenticación.'); setBusy(false); }
  }

  async function command(payload: Record<string, unknown>) {
    if (!configuration) return undefined;
    const response = await fetch('/api/product/catalog', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-impulso-csrf': configuration.csrfToken }, body: JSON.stringify(payload) });
    const body = await response.json() as { ok: boolean; impulses?: ImpulseCatalogCard[]; selectedImpulseId?: string; error?: { message: string } };
    if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'La operación no pudo completarse.');
    setImpulses(body.impulses ?? []);
    return body;
  }

  async function createImpulse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setMessage(undefined);
    try {
      await command({ action: 'create', name: form.get('name'), description: form.get('description'), filePolicy: form.get('filePolicy') });
      setShowCreate(false); setMessage('Impulse creado. Conecta conscientemente su repositorio desde la tarjeta.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo crear.'); }
    finally { setBusy(false); }
  }

  async function openImpulse(impulseId: string) {
    setBusy(true);
    try {
      await command({ action: 'select', impulseId });
      const impulse = impulses.find((item) => item.id === impulseId);
      const eligibleProfile = impulse?.profiles.find((profile) => profile.status === 'eligible');
      router.push(eligibleProfile ? `/editorial?profileId=${encodeURIComponent(eligibleProfile.id)}` : '/workspace');
    }
    catch (error) { setMessage(error instanceof Error ? error.message : 'No tienes acceso.'); setBusy(false); }
  }

  async function connectLocal(impulseId: string) {
    setBusy(true); setMessage(undefined);
    try {
      const state = await connectLocalDirectory(impulseId);
      await command({ action: 'local_state', impulseId, state });
      setMessage(state === 'CONECTADO' ? 'Repositorio local conectado y manifiesto creado.' : 'REQUIERE RECONEXIÓN');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'La carpeta no se conectó.'); }
    finally { setBusy(false); }
  }

  async function updatePolicy(impulseId: string, filePolicy: FilePolicy) {
    setBusy(true); setMessage(undefined);
    try { await command({ action: 'update', impulseId, filePolicy }); setMessage(`Política ${filePolicy} preparada. La autoridad permanece en PostgreSQL.`); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo cambiar la política.'); }
    finally { setBusy(false); }
  }

  async function updateMetadata(impulseId: string, name: string, description: string) {
    setBusy(true); setMessage(undefined);
    try { await command({ action: 'update', impulseId, name, description }); setMessage('Nombre y descripción actualizados.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudieron actualizar los metadatos.'); }
    finally { setBusy(false); }
  }

  async function revalidate(impulseId: string) {
    setBusy(true);
    try {
      const state = await revalidateLocalDirectory(impulseId);
      if (state !== 'DESCONECTADO') await command({ action: 'local_state', impulseId, state });
      setMessage(state === 'CONECTADO' ? 'Permiso local vigente.' : state.replaceAll('_', ' '));
    } catch { setMessage('REQUIERE RECONEXIÓN'); }
    finally { setBusy(false); }
  }

  async function connectDrive(impulseId: string) {
    const clientId = configuration?.providers.drive.clientId;
    if (!clientId) { setMessage('Google Drive: NO CONFIGURADO.'); return; }
    setBusy(true); setMessage(undefined);
    try {
      const adapter = driveAdapters.current.get(impulseId) ?? new GoogleDriveFileAdapter(clientId);
      driveAdapters.current.set(impulseId, adapter);
      await adapter.connect();
      await adapter.ensureImpulseFolder(impulseId);
      await command({ action: 'drive_state', impulseId, state: 'CONECTADO' });
      setMessage('Google Drive conectado con consentimiento separado y carpeta estable verificada.');
    } catch (error) {
      await command({ action: 'drive_state', impulseId, state: 'REQUIERE_RECONEXION' }).catch(() => undefined);
      setMessage(error instanceof Error ? error.message : 'Google Drive requiere reconexión.');
    } finally { setBusy(false); }
  }

  async function revokeDrive(impulseId: string) {
    setBusy(true); setMessage(undefined);
    try {
      await driveAdapters.current.get(impulseId)?.revoke();
      driveAdapters.current.delete(impulseId);
      await command({ action: 'drive_state', impulseId, state: 'DESCONECTADO' });
      setMessage('Consentimiento de Google Drive revocado para esta sesión.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo revocar Google Drive.'); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (!configuration) return;
    await fetch('/api/product/auth/logout', { method: 'POST', headers: { 'x-impulso-csrf': configuration.csrfToken } });
    setImpulses([]); await load();
  }

  if (busy && !configuration) return <main className={styles.centerState}>Cargando puerta segura…</main>;
  if (!configuration) return <main className={styles.centerState}><h1>IMPULSO no pudo abrirse</h1><p>{message}</p></main>;
  if (!configuration.authenticated) return <LoginScreen configuration={configuration} busy={busy} message={message} onLocal={() => login('local-uat')} onFirebase={firebaseLogin} />;
  return <main className={styles.entryShell}>
    <header className={styles.catalogHeader}><div><p className={styles.eyebrow}>Entrada de producto</p><h1>Mis Impulsos</h1><p>Catálogo y grafos bajo autoridad PostgreSQL; archivos en réplicas portables.</p></div><div className={styles.account}><span>{configuration.user?.displayName}</span><button type="button" onClick={() => void logout()}>Cerrar sesión</button></div></header>
    {message && <p className={styles.notice} role="status">{message}</p>}
    <div className={styles.catalogActions}><button type="button" onClick={() => setShowCreate((value) => !value)}>+ Crear Impulse</button></div>
    {showCreate && <form className={styles.createForm} onSubmit={createImpulse}><label>Nombre<input name="name" maxLength={120} required /></label><label>Descripción<input name="description" maxLength={500} /></label><fieldset><legend>Archivos</legend>{(['LOCAL','DRIVE','HYBRID'] as FilePolicy[]).map((value) => <label key={value}><input type="radio" name="filePolicy" value={value} defaultChecked={value === 'LOCAL'} /> {value}</label>)}</fieldset><button className={styles.primary} disabled={busy}>Crear</button></form>}
    {!impulses.length ? <section className={styles.emptyState}><h2>Aún no tienes Impulsos</h2><p>Crea el primero y selecciona dónde conservar sus archivos.</p></section> : <section className={styles.cardGrid} aria-label="Impulsos accesibles">{impulses.map((impulse) => <ImpulseCard key={impulse.id} impulse={impulse} busy={busy} driveConfigured={configuration.providers.drive.configured} onOpen={openImpulse} onConnectLocal={connectLocal} onRevalidate={revalidate} onConnectDrive={connectDrive} onRevokeDrive={revokeDrive} onPolicy={updatePolicy} onMetadata={updateMetadata} />)}</section>}
    <footer className={styles.authorityNote}>Firebase autentica identidades. Google Drive y la carpeta local nunca sustituyen la autoridad operacional PostgreSQL.</footer>
  </main>;
}

function LoginScreen({ configuration, busy, message, onLocal, onFirebase }: { configuration: EntryConfiguration; busy: boolean; message?: string; onLocal(): void; onFirebase(method: 'google' | 'email', email?: string, password?: string): void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  return <main className={styles.loginShell}><section className={styles.loginCard}><p className={styles.eyebrow}>IMPULSO · acceso seguro</p><h1>Tu sistema editorial empieza aquí.</h1><p>Solo verás Impulsos donde tienes membresía.</p>{configuration.providers.localUat.available && <button className={styles.primary} type="button" disabled={busy} onClick={onLocal}>Entrar a UAT-CALI-20260810</button>}<button type="button" disabled={busy || !configuration.providers.firebase.configured} onClick={() => onFirebase('google')}>Continuar con Google</button><div className={styles.separator}><span>o con email</span></div><form onSubmit={(event) => { event.preventDefault(); onFirebase('email', email, password); }}><label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label><button type="submit" disabled={busy || !configuration.providers.firebase.configured}>Iniciar sesión</button></form>{!configuration.providers.firebase.configured && <p className={styles.notConfigured}>Firebase: NO CONFIGURADO · El acceso UAT local es emulado y exclusivo de desarrollo.</p>}<p className={styles.consentNote}>Entrar con Google no concede acceso a Google Drive.</p>{message && <p className={styles.error} role="alert">{message}</p>}</section></main>;
}

function ImpulseCard({ impulse, busy, driveConfigured, onOpen, onConnectLocal, onRevalidate, onConnectDrive, onRevokeDrive, onPolicy, onMetadata }: { impulse: ImpulseCatalogCard; busy: boolean; driveConfigured: boolean; onOpen(id: string): void; onConnectLocal(id: string): void; onRevalidate(id: string): void; onConnectDrive(id: string): void; onRevokeDrive(id: string): void; onPolicy(id: string, policy: FilePolicy): void; onMetadata(id: string, name: string, description: string): void }) {
  const [policy, setPolicy] = useState<FilePolicy>(impulse.filePolicy);
  const [name, setName] = useState(impulse.name); const [description, setDescription] = useState(impulse.description);
  const canLocal = impulse.filePolicy !== 'DRIVE';
  const canDrive = impulse.filePolicy !== 'LOCAL';
  const sync = impulse.filePolicy === 'DRIVE' && !driveConfigured ? 'NO CONFIGURADO' : impulse.syncState.replaceAll('_', ' ');
  return <article className={styles.impulseCard}><div className={styles.cardTop}><span>{impulse.maturity}</span><b>{impulse.role}</b></div><h2>{impulse.name}</h2><p>{impulse.description || 'Sin descripción.'}</p><dl><div><dt>Perfiles</dt><dd>{impulse.profiles.length}</dd></div><div><dt>Actividad</dt><dd>{new Date(impulse.lastActivity).toLocaleString('es-PE')}</dd></div><div><dt>Archivos</dt><dd>{impulse.filePolicy}</dd></div><div><dt>Sincronización</dt><dd>{sync}</dd></div></dl>{impulse.profiles.length > 0 && <ul>{impulse.profiles.map((profile) => <li key={profile.id}>{profile.name} · {profile.status}</li>)}</ul>}<details className={styles.metadataEditor}><summary>Editar nombre y descripción</summary><form onSubmit={(event) => { event.preventDefault(); onMetadata(impulse.id, name, description); }}><label>Nombre del Impulse<input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} required /></label><label>Descripción del Impulse<input value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></label><button type="submit" disabled={busy || (name === impulse.name && description === impulse.description)}>Guardar metadatos</button></form></details><div className={styles.policyControl}><label htmlFor={`policy-${impulse.id}`}>Política de archivos</label><select id={`policy-${impulse.id}`} value={policy} onChange={(event) => setPolicy(event.target.value as FilePolicy)}><option>LOCAL</option><option>DRIVE</option><option>HYBRID</option></select><button type="button" disabled={busy || policy === impulse.filePolicy} onClick={() => onPolicy(impulse.id, policy)}>Guardar política</button></div><div className={styles.cardActions}><button className={styles.primary} type="button" disabled={busy} onClick={() => onOpen(impulse.id)}>Abrir y continuar</button>{canLocal && <button type="button" disabled={busy || !localDirectorySupported()} onClick={() => onConnectLocal(impulse.id)}>Conectar carpeta</button>}{canLocal && <button type="button" disabled={busy} onClick={() => onRevalidate(impulse.id)}>Revalidar</button>}{canDrive && driveConfigured && <button type="button" disabled={busy} onClick={() => onConnectDrive(impulse.id)}>Conectar / reconectar Drive</button>}{canDrive && driveConfigured && <button type="button" disabled={busy || impulse.driveState === 'DESCONECTADO' || impulse.driveState === 'NO_CONFIGURADO'} onClick={() => onRevokeDrive(impulse.id)}>Revocar Drive</button>}</div>{canDrive && !driveConfigured && <p className={styles.notConfigured}>Google Drive: NO CONFIGURADO. Consentimiento separado del login.</p>}</article>;
}
