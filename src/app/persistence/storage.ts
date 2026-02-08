import type { WorkspaceState } from '../domain/workspace';

const LOCAL_STORAGE_KEY = 'gamehub.workspace.v1';
const TAURI_STORE_FILE = 'gamehub-state.json';
const TAURI_STORE_KEY = 'workspace';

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

async function getTauriStore(): Promise<StoreLike | null> {
  if (!hasTauriRuntime()) {
    return null;
  }

  if (!tauriStorePromise) {
    tauriStorePromise = import('@tauri-apps/plugin-store')
      .then(async (module) => {
        const store = await module.Store.load(TAURI_STORE_FILE);
        return store as StoreLike;
      })
      .catch(() => null);
  }

  return tauriStorePromise;
}

export async function loadPersistedWorkspace(): Promise<unknown | null> {
  const tauriStore = await getTauriStore();
  if (tauriStore) {
    const fromStore = await tauriStore.get<unknown>(TAURI_STORE_KEY);
    if (fromStore) {
      return fromStore;
    }
  }

  if (canUseDomStorage()) {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function persistWorkspace(state: WorkspaceState): Promise<void> {
  const tauriStore = await getTauriStore();
  if (tauriStore) {
    await tauriStore.set(TAURI_STORE_KEY, state);
    await tauriStore.save();
  }

  if (canUseDomStorage()) {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  }
}
