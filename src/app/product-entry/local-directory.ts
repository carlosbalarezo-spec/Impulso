'use client';

import { IMPULSE_DIRECTORY_STRUCTURE } from '@/lib/product-entry/fileRepository';

const DB_NAME = 'impulso-file-repositories';
const STORE_NAME = 'directory-handles';

type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission(options?: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options?: { mode: 'readwrite' }): Promise<PermissionState>;
};

export function localDirectorySupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window && 'indexedDB' in window;
}
export async function connectLocalDirectory(impulseId: string): Promise<'CONECTADO' | 'REQUIERE_RECONEXION'> {
  if (!localDirectorySupported()) return 'REQUIERE_RECONEXION';
  const picker = window as typeof window & { showDirectoryPicker(): Promise<FileSystemDirectoryHandle> };
  const handle = await picker.showDirectoryPicker();
  const permission = await requestPermission(handle);
  if (permission !== 'granted') return 'REQUIERE_RECONEXION';
  const impulseFolder = await handle.getDirectoryHandle('IMPULSO', { create: true });
  const scoped = await impulseFolder.getDirectoryHandle(impulseId, { create: true });
  for (const directory of IMPULSE_DIRECTORY_STRUCTURE) await scoped.getDirectoryHandle(directory, { create: true });
  const file = await scoped.getFileHandle('impulso-manifest.json', { create: true });
  const writable = await file.createWritable();
  await writable.write(JSON.stringify({
    schemaVersion: 1,
    impulseId,
    role: 'portable-replica-not-operational-authority',
    directories: IMPULSE_DIRECTORY_STRUCTURE,
    entries: [],
  }, null, 2));
  await writable.close();
  await saveHandle(impulseId, handle);
  return 'CONECTADO';
}

export async function revalidateLocalDirectory(impulseId: string): Promise<'CONECTADO' | 'REQUIERE_RECONEXION' | 'DESCONECTADO'> {
  const handle = await loadHandle(impulseId);
  if (!handle) return 'DESCONECTADO';
  return await queryPermission(handle) === 'granted' ? 'CONECTADO' : 'REQUIERE_RECONEXION';
}

async function queryPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const capable = handle as PermissionCapableHandle;
  return typeof capable.queryPermission === 'function' ? capable.queryPermission({ mode: 'readwrite' }) : 'prompt';
}

async function requestPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const capable = handle as PermissionCapableHandle;
  const current = await queryPermission(handle);
  if (current === 'granted') return current;
  return capable.requestPermission({ mode: 'readwrite' });
}

async function saveHandle(impulseId: string, handle: FileSystemDirectoryHandle): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(handle, impulseId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

async function loadHandle(impulseId: string): Promise<FileSystemDirectoryHandle | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const database = await openDatabase();
  const result = await new Promise<FileSystemDirectoryHandle | undefined>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(impulseId);
    request.onsuccess = () => resolve(request.result as FileSystemDirectoryHandle | undefined);
    request.onerror = () => reject(request.error);
  });
  database.close();
  return result;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
