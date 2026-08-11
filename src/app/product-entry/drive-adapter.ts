'use client';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface GoogleTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentityServices {
  accounts: { oauth2: { initTokenClient(options: { client_id: string; scope: string; callback(response: { access_token?: string; error?: string }): void }): GoogleTokenClient; revoke(token: string, callback: () => void): void } };
}

let googleIdentityServicesPromise: Promise<GoogleIdentityServices> | undefined;

function loadGoogleIdentityServices(): Promise<GoogleIdentityServices> {
  const current = (window as typeof window & { google?: GoogleIdentityServices }).google;
  if (current) return Promise.resolve(current);
  if (googleIdentityServicesPromise) return googleIdentityServicesPromise;
  const pending = new Promise<GoogleIdentityServices>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const loaded = (window as typeof window & { google?: GoogleIdentityServices }).google;
      if (loaded) resolve(loaded);
      else reject(new Error('Google Identity Services no esta disponible.'));
    };
    script.onerror = () => reject(new Error('Google Identity Services no pudo cargarse.'));
    document.head.appendChild(script);
  }).catch((error) => {
    googleIdentityServicesPromise = undefined;
    throw error;
  });
  googleIdentityServicesPromise = pending;
  return pending;
}

export class GoogleDriveFileAdapter {
  private accessToken?: string;
  constructor(private readonly clientId: string) {}

  async connect(): Promise<void> {
    const google = await loadGoogleIdentityServices();
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: DRIVE_SCOPE,
        callback: (response) => {
          if (!response.access_token) { reject(new Error(response.error ?? 'Consentimiento de Drive no concedido.')); return; }
          this.accessToken = response.access_token;
          resolve();
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    });
  }

  async ensureImpulseFolder(impulseId: string): Promise<string> {
    const token = this.requireToken();
    const root = await this.findOrCreateFolder(token, 'IMPULSO');
    return this.findOrCreateFolder(token, impulseId, root);
  }

  revoke(): Promise<void> {
    const token = this.accessToken;
    this.accessToken = undefined;
    if (!token) return Promise.resolve();
    return new Promise((resolve) => {
      const google = (window as typeof window & { google?: GoogleIdentityServices }).google;
      google?.accounts.oauth2.revoke(token, resolve);
      if (!google) resolve();
    });
  }

  private async findOrCreateFolder(token: string, name: string, parentId?: string): Promise<string> {
    const parent = parentId ? ` and '${parentId}' in parents` : '';
    const query = encodeURIComponent(`name='${name.replaceAll("'", "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parent}`);
    const found = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id,name)&pageSize=1`, { headers: { Authorization: `Bearer ${token}` } });
    if (!found.ok) throw new Error('Google Drive rechazó la consulta de carpeta.');
    const list = await found.json() as { files?: Array<{ id: string }> };
    if (list.files?.[0]) return list.files[0].id;
    const created = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parentId ? [parentId] : undefined }),
    });
    if (!created.ok) throw new Error('Google Drive no pudo crear la carpeta estable.');
    return ((await created.json()) as { id: string }).id;
  }

  private requireToken(): string {
    if (!this.accessToken) throw new Error('Google Drive requiere consentimiento separado.');
    return this.accessToken;
  }
}
