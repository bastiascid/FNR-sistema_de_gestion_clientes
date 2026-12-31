'use client';

const DB_NAME = 'fnr-local-backup-db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'backup-file-handle';
const DEFAULT_FILENAME = 'respaldo_fnr_local.json';

const LS_LAST_AT = 'fnr_last_backup_at';
const LS_FILENAME = 'fnr_backup_filename';
const LS_COUNTS = 'fnr_last_backup_counts';

interface WritableFileStreamLike {
  write: (data: string | Blob) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandleLike {
  name: string;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<WritableFileStreamLike>;
}

interface WindowWithFilePicker extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileHandleLike>;
}

export interface BackupMetadata {
  lastBackupAt: string | null;
  fileName: string | null;
  counts: { clientes: number; movimientos: number } | null;
  supportsDirectOverwrite: boolean;
}

export interface BackupResult {
  ok: boolean;
  cancelled?: boolean;
  mode?: 'overwrite' | 'download';
  fileName?: string;
  totales?: { clientes: number; movimientos: number };
  timestamp?: string;
  error?: string;
}

export function supportsFileSystemAccess(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as WindowWithFilePicker).showSaveFilePicker === 'function';
}

function openHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSavedHandle(): Promise<FileHandleLike | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileHandleLike) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function saveHandle(handle: FileHandleLike): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openHandleDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LS_FILENAME, handle.name);
  }
}

export async function clearSavedBackupHandle(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await openHandleDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Ignore storage cleanup errors
    }
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(LS_FILENAME);
  }
}

export async function getBackupMetadata(): Promise<BackupMetadata> {
  const supportsDirectOverwrite = supportsFileSystemAccess();
  if (typeof localStorage === 'undefined') {
    return { lastBackupAt: null, fileName: null, counts: null, supportsDirectOverwrite };
  }

  let fileName = localStorage.getItem(LS_FILENAME);
  if (supportsDirectOverwrite) {
    const handle = await getSavedHandle();
    if (handle?.name) {
      fileName = handle.name;
    } else {
      fileName = null;
    }
  }

  const lastBackupAt = localStorage.getItem(LS_LAST_AT);
  let counts: { clientes: number; movimientos: number } | null = null;
  try {
    const rawCounts = localStorage.getItem(LS_COUNTS);
    if (rawCounts) counts = JSON.parse(rawCounts);
  } catch {
    counts = null;
  }

  return { lastBackupAt, fileName, counts, supportsDirectOverwrite };
}

function triggerBrowserDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function ensureWritePermission(handle: FileHandleLike): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (handle.requestPermission) {
      const requested = await handle.requestPermission({ mode: 'readwrite' });
      return requested === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function runLocalBackup(options?: {
  chooseNewFile?: boolean;
  interactive?: boolean;
}): Promise<BackupResult> {
  const { chooseNewFile = false, interactive = true } = options || {};

  try {
    let handle: FileHandleLike | null = null;
    const canUseFilePicker = supportsFileSystemAccess();

    // Acquire/verify file handle BEFORE async fetch so browser preserves the user gesture
    if (canUseFilePicker) {
      const win = window as WindowWithFilePicker;
      if (!chooseNewFile) {
        handle = await getSavedHandle();
      }

      if (handle) {
        const granted = await ensureWritePermission(handle);
        if (!granted) {
          handle = null;
        }
      }

      if (!handle && (interactive || chooseNewFile) && win.showSaveFilePicker) {
        try {
          handle = await win.showSaveFilePicker({
            suggestedName: DEFAULT_FILENAME,
            types: [
              {
                description: 'Respaldo FNR (JSON)',
                accept: { 'application/json': ['.json'] },
              },
            ],
          });
          await saveHandle(handle);
        } catch (pickerErr: any) {
          if (pickerErr?.name === 'AbortError') {
            return { ok: false, cancelled: true };
          }
          // Fall back to standard download if picker fails unexpectedly
          handle = null;
        }
      }
    }

    const res = await fetch('/api/backup', {
      method: 'GET',
      cache: 'no-store',
    });

    if (!res.ok) {
      const contentType = res.headers.get('content-type') || '';
      const errData = contentType.includes('application/json') ? await res.json() : null;
      throw new Error(errData?.error || `Error ${res.status} al descargar el respaldo.`);
    }

    const rawText = await res.text();
    let parsed: { fecha_respaldo?: string; totales?: { clientes: number; movimientos: number } } = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // Keep rawText even if metadata parse fails
    }

    const timestamp = parsed.fecha_respaldo || new Date().toISOString();
    const totales = parsed.totales;
    let mode: 'overwrite' | 'download' = 'download';
    let fileName = DEFAULT_FILENAME;

    if (handle) {
      try {
        const writable = await handle.createWritable();
        await writable.write(rawText);
        await writable.close();
        mode = 'overwrite';
        fileName = handle.name || DEFAULT_FILENAME;
      } catch {
        // If writing to handle fails (e.g. moved/deleted drive), fall back to download
        triggerBrowserDownload(rawText, DEFAULT_FILENAME);
        mode = 'download';
      }
    } else {
      triggerBrowserDownload(rawText, DEFAULT_FILENAME);
      mode = 'download';
    }

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_LAST_AT, timestamp);
      if (totales) {
        localStorage.setItem(LS_COUNTS, JSON.stringify(totales));
      }
    }

    return {
      ok: true,
      mode,
      fileName,
      totales,
      timestamp,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Error inesperado al generar el respaldo local.',
    };
  }
}
