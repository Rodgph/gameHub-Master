import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isTauriRuntime } from '../widgetRuntime';

const AUTH_STORE_FILE = 'gamehub-auth.json';
const AUTH_STORAGE_PREFIX = 'supabase.auth.';

type AuthMode = 'required' | 'disabled';

interface StorageLike {
  getItem: (key: string) => string | null | Promise<string | null>;
  setItem: (key: string, value: string) => void | Promise<void>;
  removeItem: (key: string) => void | Promise<void>;
}

interface StoreLike {
  get: <T>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
  save: () => Promise<void>;
}

let tauriAuthStorePromise: Promise<StoreLike | null> | null = null;
let supabaseClient: SupabaseClient | null = null;

function readAuthMode(): AuthMode {
  const rawMode = typeof import.meta.env.VITE_AUTH_MODE === 'string'
    ? import.meta.env.VITE_AUTH_MODE.trim().toLowerCase()
    : '';

  if (rawMode === 'disabled') {
    return 'disabled';
  }

  return 'required';
}

const authMode = readAuthMode();

export function isAuthEnabled(): boolean {
  return authMode !== 'disabled';
}

function readSupabaseUrl(): string {
  return typeof import.meta.env.VITE_SUPABASE_URL === 'string'
    ? import.meta.env.VITE_SUPABASE_URL.trim()
    : '';
}

function readSupabaseAnonKey(): string {
  return typeof import.meta.env.VITE_SUPABASE_ANON_KEY === 'string'
    ? import.meta.env.VITE_SUPABASE_ANON_KEY.trim()
    : '';
}

export function isSupabaseConfigured(): boolean {
  if (!isAuthEnabled()) {
    return true;
  }

  return readSupabaseUrl().length > 0 && readSupabaseAnonKey().length > 0;
}

export function getSupabaseConfigurationError(): string | null {
  if (!isAuthEnabled()) {
    return null;
  }

  const missing: string[] = [];
  if (readSupabaseUrl().length === 0) {
    missing.push('VITE_SUPABASE_URL');
  }
  if (readSupabaseAnonKey().length === 0) {
    missing.push('VITE_SUPABASE_ANON_KEY');
  }

  if (missing.length === 0) {
    return null;
  }

  return `Configuração ausente: ${missing.join(', ')}.`;
}

async function getTauriAuthStore(): Promise<StoreLike | null> {
  if (!isTauriRuntime()) {
    return null;
  }

  if (!tauriAuthStorePromise) {
    tauriAuthStorePromise = import('@tauri-apps/plugin-store')
      .then(async (module) => {
        const store = await module.Store.load(AUTH_STORE_FILE);
        return store as StoreLike;
      })
      .catch((error) => {
        console.warn('[auth] Falha ao inicializar store para sessão. Fallback para localStorage.', error);
        return null;
      });
  }

  const store = await tauriAuthStorePromise;
  if (!store) {
    tauriAuthStorePromise = null;
  }

  return store;
}

function localStorageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

const browserStorage: StorageLike = {
  getItem: (key) => {
    if (!localStorageAvailable()) {
      return null;
    }

    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    if (!localStorageAvailable()) {
      return;
    }

    try {
      window.localStorage.setItem(key, value);
    } catch {
      // no-op
    }
  },
  removeItem: (key) => {
    if (!localStorageAvailable()) {
      return;
    }

    try {
      window.localStorage.removeItem(key);
    } catch {
      // no-op
    }
  },
};

const tauriStorage: StorageLike = {
  getItem: async (key) => {
    const store = await getTauriAuthStore();
    if (!store) {
      return browserStorage.getItem(key);
    }

    const value = await store.get<string>(`${AUTH_STORAGE_PREFIX}${key}`);
    if (typeof value === 'string') {
      return value;
    }

    return browserStorage.getItem(key);
  },
  setItem: async (key, value) => {
    const store = await getTauriAuthStore();
    if (!store) {
      browserStorage.setItem(key, value);
      return;
    }

    await store.set(`${AUTH_STORAGE_PREFIX}${key}`, value);
    await store.save();
  },
  removeItem: async (key) => {
    const store = await getTauriAuthStore();
    if (!store) {
      browserStorage.removeItem(key);
      return;
    }

    await store.delete(`${AUTH_STORAGE_PREFIX}${key}`);
    await store.save();
  },
};

function getAuthStorageAdapter(): StorageLike {
  if (isTauriRuntime()) {
    return tauriStorage;
  }

  return browserStorage;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isAuthEnabled()) {
    return null;
  }

  if (!isSupabaseConfigured()) {
    return null;
  }

  if (!supabaseClient) {
    supabaseClient = createClient(readSupabaseUrl(), readSupabaseAnonKey(), {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        storage: getAuthStorageAdapter(),
      },
    });
  }

  return supabaseClient;
}

