import type { WorkspaceState } from '../domain/workspace';

const LOCAL_STORAGE_KEY = 'gamehub.workspace.v1';
const TAURI_STORE_FILE = 'gamehub-state.json';
const TAURI_STORE_KEY = 'workspace';
const TAURI_STORE_LOAD_TIMEOUT_MS = 3000;
const TAURI_STORE_IO_TIMEOUT_MS = 2500;

interface StoreLike {
  get: <T>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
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

export async function loadPersistedWorkspace(): Promise<unknown | null> {
  const tauriStore = await getTauriStore();
  if (tauriStore) {
    try {
      const fromStore = await withTimeout(
        tauriStore.get<unknown>(TAURI_STORE_KEY),
        TAURI_STORE_IO_TIMEOUT_MS,
        'Store.get(workspace)',
      );
      if (fromStore !== undefined && fromStore !== null) {
        return fromStore;
      }
    } catch (error) {
      console.error('[storage] Falha ao ler workspace do Tauri store', error);
    }
  }

  if (canUseDomStorage()) {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return null;
        }
      }
    } catch (error) {
      console.error('[storage] Falha ao ler workspace do localStorage', error);
    }
  }

  return null;
}

export async function persistWorkspace(state: WorkspaceState): Promise<void> {
  const tauriStore = await getTauriStore();
  if (tauriStore) {
    try {
      await withTimeout(
        tauriStore.set(TAURI_STORE_KEY, state),
        TAURI_STORE_IO_TIMEOUT_MS,
        'Store.set(workspace)',
      );
      await withTimeout(tauriStore.save(), TAURI_STORE_IO_TIMEOUT_MS, 'Store.save');
    } catch (error) {
      console.error('[storage] Falha ao salvar workspace no Tauri store', error);
    }
  }

  if (canUseDomStorage()) {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.error('[storage] Falha ao salvar workspace no localStorage', error);
    }
  }
}

export async function clearPersistedWorkspace(): Promise<void> {
  const tauriStore = await getTauriStore();
  if (tauriStore) {
    try {
      await withTimeout(
        tauriStore.set(TAURI_STORE_KEY, null),
        TAURI_STORE_IO_TIMEOUT_MS,
        'Store.set(workspace=null)',
      );
      await withTimeout(tauriStore.save(), TAURI_STORE_IO_TIMEOUT_MS, 'Store.save');
    } catch (error) {
      console.error('[storage] Falha ao limpar workspace no Tauri store', error);
    }
  }

  if (canUseDomStorage()) {
    try {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch (error) {
      console.error('[storage] Falha ao limpar workspace no localStorage', error);
    }
  }
}
