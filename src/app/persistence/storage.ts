import type { WorkspaceState } from '../domain/workspace';

const LEGACY_LOCAL_STORAGE_KEY = 'gamehub.workspace.v1';
const LOCAL_STORAGE_KEY_PREFIX = `${LEGACY_LOCAL_STORAGE_KEY}:`;

const TAURI_STORE_FILE = 'gamehub-state.json';
const LEGACY_TAURI_STORE_KEY = 'workspace';
const TAURI_STORE_KEY_PREFIX = 'workspace:';

const TAURI_STORE_LOAD_TIMEOUT_MS = 3000;
const TAURI_STORE_IO_TIMEOUT_MS = 2500;

interface StoreLike {
  get: <T>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
  save: () => Promise<void>;
}

let tauriStorePromise: Promise<StoreLike | null> | null = null;

function canUseDomStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function hasTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

function timeoutError(operation: string, timeoutMs: number): Error {
  return new Error(`[storage] Timeout em ${operation} apos ${timeoutMs}ms`);
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(timeoutError(label, timeoutMs));
    }, timeoutMs);

    operation.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function getTauriStore(): Promise<StoreLike | null> {
  if (!hasTauriRuntime()) {
    return null;
  }

  if (!tauriStorePromise) {
    tauriStorePromise = withTimeout(
      import('@tauri-apps/plugin-store'),
      TAURI_STORE_LOAD_TIMEOUT_MS,
      'import do plugin-store',
    )
      .then(async (module) => {
        const store = await withTimeout(
          module.Store.load(TAURI_STORE_FILE),
          TAURI_STORE_LOAD_TIMEOUT_MS,
          'Store.load',
        );
        return store as StoreLike;
      })
      .catch((error) => {
        console.warn('[storage] Plugin store indisponivel. Seguindo com fallback localStorage.', error);
        return null;
      });
  }

  const store = await tauriStorePromise;
  if (!store) {
    tauriStorePromise = null;
  }

  return store;
}

function normalizeUserId(userId: string): string {
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : 'anonymous';
}

function workspaceStoreKey(userId: string): string {
  return `${TAURI_STORE_KEY_PREFIX}${normalizeUserId(userId)}`;
}

function workspaceLocalStorageKey(userId: string): string {
  return `${LOCAL_STORAGE_KEY_PREFIX}${normalizeUserId(userId)}`;
}

function parsePersisted(raw: string): unknown | null {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function readLocalStorageValue(key: string): unknown | null {
  if (!canUseDomStorage()) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return null;
    }

    return parsePersisted(raw);
  } catch (error) {
    console.error('[storage] Falha ao ler workspace do localStorage', error);
    return null;
  }
}

function writeLocalStorageValue(key: string, value: unknown): void {
  if (!canUseDomStorage()) {
    return;
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error('[storage] Falha ao salvar workspace no localStorage', error);
  }
}

async function readStoreValue(store: StoreLike, key: string): Promise<unknown | null> {
  try {
    const value = await withTimeout(
      store.get<unknown>(key),
      TAURI_STORE_IO_TIMEOUT_MS,
      `Store.get(${key})`,
    );
    if (value === undefined || value === null) {
      return null;
    }

    return value;
  } catch (error) {
    console.error(`[storage] Falha ao ler workspace do Tauri store (${key})`, error);
    return null;
  }
}

async function writeStoreValue(store: StoreLike, key: string, value: unknown): Promise<void> {
  try {
    await withTimeout(
      store.set(key, value),
      TAURI_STORE_IO_TIMEOUT_MS,
      `Store.set(${key})`,
    );
    await withTimeout(store.save(), TAURI_STORE_IO_TIMEOUT_MS, 'Store.save');
  } catch (error) {
    console.error(`[storage] Falha ao salvar workspace no Tauri store (${key})`, error);
  }
}

async function removeStoreValue(store: StoreLike, key: string): Promise<void> {
  try {
    await withTimeout(
      store.delete(key),
      TAURI_STORE_IO_TIMEOUT_MS,
      `Store.delete(${key})`,
    );
    await withTimeout(store.save(), TAURI_STORE_IO_TIMEOUT_MS, 'Store.save');
  } catch (error) {
    console.error(`[storage] Falha ao limpar workspace no Tauri store (${key})`, error);
  }
}

export async function loadPersistedWorkspace(userId: string): Promise<unknown | null> {
  const normalizedUserId = normalizeUserId(userId);
  const scopedStoreKey = workspaceStoreKey(normalizedUserId);
  const scopedLocalKey = workspaceLocalStorageKey(normalizedUserId);

  const tauriStore = await getTauriStore();

  if (tauriStore) {
    const scopedStoreWorkspace = await readStoreValue(tauriStore, scopedStoreKey);
    if (scopedStoreWorkspace !== null) {
      return scopedStoreWorkspace;
    }
  }

  const scopedLocalWorkspace = readLocalStorageValue(scopedLocalKey);
  if (scopedLocalWorkspace !== null) {
    return scopedLocalWorkspace;
  }

  let legacyWorkspace: unknown | null = null;

  if (tauriStore) {
    legacyWorkspace = await readStoreValue(tauriStore, LEGACY_TAURI_STORE_KEY);
  }

  if (legacyWorkspace === null) {
    legacyWorkspace = readLocalStorageValue(LEGACY_LOCAL_STORAGE_KEY);
  }

  if (legacyWorkspace !== null) {
    if (tauriStore) {
      await writeStoreValue(tauriStore, scopedStoreKey, legacyWorkspace);
    }
    writeLocalStorageValue(scopedLocalKey, legacyWorkspace);
    return legacyWorkspace;
  }

  return null;
}

export async function persistWorkspace(userId: string, state: WorkspaceState): Promise<void> {
  const normalizedUserId = normalizeUserId(userId);
  const scopedStoreKey = workspaceStoreKey(normalizedUserId);
  const scopedLocalKey = workspaceLocalStorageKey(normalizedUserId);

  const tauriStore = await getTauriStore();
  if (tauriStore) {
    await writeStoreValue(tauriStore, scopedStoreKey, state);
  }

  writeLocalStorageValue(scopedLocalKey, state);
}

export async function clearPersistedWorkspace(userId: string): Promise<void> {
  const normalizedUserId = normalizeUserId(userId);
  const scopedStoreKey = workspaceStoreKey(normalizedUserId);
  const scopedLocalKey = workspaceLocalStorageKey(normalizedUserId);

  const tauriStore = await getTauriStore();
  if (tauriStore) {
    await removeStoreValue(tauriStore, scopedStoreKey);
  }

  if (canUseDomStorage()) {
    try {
      window.localStorage.removeItem(scopedLocalKey);
    } catch (error) {
      console.error('[storage] Falha ao limpar workspace no localStorage', error);
    }
  }
}

