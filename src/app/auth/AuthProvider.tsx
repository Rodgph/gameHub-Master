import type { Session, User } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  getSupabaseClient,
  isAuthEnabled,
  isSupabaseConfigured,
  getSupabaseConfigurationError,
} from '../backend/supabaseClient';
import { AuthContext } from './AuthContext';
import type {
  AuthContextValue,
  PrivacyOption,
  Profile,
  ProfileLinks,
  ProfileRole,
  ProfileUpdateInput,
  SignInInput,
  SignUpInput,
} from './types';
import {
  normalizePrivacy,
  normalizeProfileLinks,
  normalizeUsername,
  sanitizeBio,
  sanitizeDisplayName,
  usernameFromEmail,
  USERNAME_REGEX,
  validateBio,
  validateDisplayName,
  validateLinks,
  validateUsername,
} from './validation';

interface AuthProviderProps {
  children: ReactNode;
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  bio: string;
  links: unknown;
  privacy: PrivacyOption;
  role: ProfileRole;
  created_at: string;
  updated_at: string;
}

const PROFILE_SELECT = 'id,username,display_name,avatar_path,bio,links,privacy,role,created_at,updated_at';
const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const value = error as { code?: unknown; error_code?: unknown };
  if (typeof value.code === 'string') {
    return value.code;
  }

  if (typeof value.error_code === 'string') {
    return value.error_code;
  }

  return null;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return error;
  }

  if (typeof error === 'object' && error !== null) {
    const value = error as { message?: unknown };
    if (typeof value.message === 'string' && value.message.trim().length > 0) {
      return value.message;
    }
  }

  return 'Erro desconhecido.';
}

function normalizeError(error: unknown): string {
  const message = errorMessage(error).toLowerCase();
  const code = errorCode(error);

  if (code === 'PGRST205' && message.includes("public.profiles")) {
    return 'Supabase ainda nao foi inicializado: tabela public.profiles ausente. Aplique a migration de auth/profile no projeto.';
  }

  if (code === '23505' && message.includes('username')) {
    return 'Este @username ja esta em uso.';
  }

  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'Email ou senha invalidos.';
  }

  if (message.includes('user already registered')) {
    return 'Este email ja esta cadastrado.';
  }

  if (code === 'signup_disabled' || message.includes('signups not allowed')) {
    return 'Cadastro desativado no Supabase. Ative "Enable signups" no provider de Email.';
  }

  if (code === '42501' && message.includes('row-level security policy')) {
    return 'Permissao insuficiente para gravar perfil. Faca login e tente novamente.';
  }

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Email ainda nao confirmado. Confirme seu email ou desative confirmacao de email no Supabase para o MVP.';
  }

  if (
    code === 'over_email_send_rate_limit'
    || code === 'over_request_rate_limit'
    || message.includes('email rate limit exceeded')
    || message.includes('rate limit')
  ) {
    return 'Limite de envio de email excedido. Aguarde alguns minutos e tente novamente, ou use Login se a conta ja foi criada.';
  }

  return errorMessage(error);
}

function readProfileLinks(value: unknown): ProfileLinks {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const raw = value as Record<string, unknown>;
  const links: ProfileLinks = {};

  const keys: Array<keyof ProfileLinks> = ['twitch', 'youtube', 'discord', 'steam', 'x', 'website'];
  keys.forEach((key) => {
    const entry = raw[key];
    if (typeof entry === 'string') {
      links[key] = entry;
    }
  });

  return normalizeProfileLinks(links);
}

function isProfileRow(value: unknown): value is ProfileRow {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string'
    && typeof row.username === 'string'
    && typeof row.display_name === 'string'
    && (typeof row.avatar_path === 'string' || row.avatar_path === null)
    && typeof row.bio === 'string'
    && (row.privacy === 'public' || row.privacy === 'private')
    && (row.role === 'user' || row.role === 'admin')
    && typeof row.created_at === 'string'
    && typeof row.updated_at === 'string'
  );
}

function fallbackUsernameForUser(user: User): string {
  const emailCandidate = normalizeUsername(usernameFromEmail(user.email));
  if (USERNAME_REGEX.test(emailCandidate)) {
    return emailCandidate;
  }

  const suffix = user.id.replace(/-/g, '').slice(0, 8);
  return `player_${suffix}`.slice(0, 24);
}

function fallbackDisplayNameForUser(user: User): string {
  const metadata = typeof user.user_metadata === 'object' && user.user_metadata !== null
    ? user.user_metadata as Record<string, unknown>
    : {};

  const fromMetadata = typeof metadata.display_name === 'string'
    ? sanitizeDisplayName(metadata.display_name)
    : '';

  if (fromMetadata.length >= 2) {
    return fromMetadata.slice(0, 40);
  }

  const fromEmail = usernameFromEmail(user.email);
  if (fromEmail.length >= 2) {
    return sanitizeDisplayName(fromEmail).slice(0, 40);
  }

  return 'Player';
}

export function AuthProvider({ children }: AuthProviderProps) {
  const authEnabled = isAuthEnabled();
  const authConfigured = !authEnabled || isSupabaseConfigured();
  const client = useMemo(() => getSupabaseClient(), []);

  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(authEnabled && authConfigured);
  const [error, setError] = useState<string | null>(() => (
    authConfigured ? null : getSupabaseConfigurationError()
  ));

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const mapProfile = useCallback((row: ProfileRow): Profile => {
    const avatarPath = typeof row.avatar_path === 'string' ? row.avatar_path : null;
    const avatarUrl = avatarPath && client
      ? client.storage.from('avatars').getPublicUrl(avatarPath).data.publicUrl
      : null;

    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      avatar_path: avatarPath,
      avatar_url: avatarUrl,
      bio: row.bio,
      links: readProfileLinks(row.links),
      privacy: row.privacy,
      role: row.role,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }, [client]);

  const ensureProfileExists = useCallback(async (
    targetUser: User,
    preferred?: { username?: string; displayName?: string; privacy?: PrivacyOption },
  ): Promise<string | null> => {
    if (!client) {
      return 'Cliente Supabase indisponivel.';
    }

    const preferredUsername = preferred?.username
      ? normalizeUsername(preferred.username)
      : fallbackUsernameForUser(targetUser);

    const baseUsername = USERNAME_REGEX.test(preferredUsername)
      ? preferredUsername
      : fallbackUsernameForUser(targetUser);

    const displayName = sanitizeDisplayName(preferred?.displayName ?? fallbackDisplayNameForUser(targetUser)).slice(0, 40);
    const privacy = preferred?.privacy ?? 'public';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const suffix = attempt === 0 ? '' : `_${attempt}`;
      const maxBaseLength = Math.max(3, 24 - suffix.length);
      const attemptUsername = `${baseUsername.slice(0, maxBaseLength)}${suffix}`;

      const { error: upsertError } = await client
        .from('profiles')
        .upsert(
          {
            id: targetUser.id,
            username: attemptUsername,
            display_name: displayName,
            privacy,
            bio: '',
            links: {},
            role: 'user',
          },
          { onConflict: 'id' },
        );

      if (!upsertError) {
        return null;
      }

      const normalized = normalizeError(upsertError);
      if (!(normalized.includes('username') && attempt < 4)) {
        return normalized;
      }
    }

    return 'Nao foi possivel reservar um username disponivel.';
  }, [client]);

  const loadProfileForUser = useCallback(async (targetUser: User): Promise<string | null> => {
    if (!client) {
      return 'Cliente Supabase indisponivel.';
    }

    const readCurrent = async (): Promise<ProfileRow | null> => {
      const { data, error: selectError } = await client
        .from('profiles')
        .select(PROFILE_SELECT)
        .eq('id', targetUser.id)
        .maybeSingle();

      if (selectError) {
        throw selectError;
      }

      if (!data) {
        return null;
      }

      if (!isProfileRow(data)) {
        throw new Error('Perfil recebido com formato invalido.');
      }

      return data;
    };

    try {
      let row = await readCurrent();

      if (!row) {
        const ensureError = await ensureProfileExists(targetUser);
        if (ensureError) {
          setError(ensureError);
          return ensureError;
        }

        row = await readCurrent();
      }

      if (!row) {
        const missingProfileError = 'Perfil nao encontrado apos criacao.';
        setError(missingProfileError);
        return missingProfileError;
      }

      setProfile(mapProfile(row));
      return null;
    } catch (loadError) {
      const normalized = normalizeError(loadError);
      setError(normalized);
      return normalized;
    }
  }, [client, ensureProfileExists, mapProfile]);

  const refreshProfile = useCallback(async () => {
    if (!user) {
      setProfile(null);
      return;
    }

    await loadProfileForUser(user);
  }, [loadProfileForUser, user]);

  const signIn = useCallback(async (input: SignInInput): Promise<string | null> => {
    if (!authEnabled) {
      return null;
    }

    if (!client) {
      const configurationError = getSupabaseConfigurationError() ?? 'Cliente Supabase indisponivel.';
      setError(configurationError);
      return configurationError;
    }

    clearError();

    const email = input.email.trim().toLowerCase();
    if (!email || !input.password) {
      const message = 'Informe email e senha.';
      setError(message);
      return message;
    }

    const { error: signInError } = await client.auth.signInWithPassword({
      email,
      password: input.password,
    });

    if (signInError) {
      const normalized = normalizeError(signInError);
      setError(normalized);
      return normalized;
    }

    return null;
  }, [authEnabled, clearError, client]);

  const signUp = useCallback(async (input: SignUpInput): Promise<string | null> => {
    if (!authEnabled) {
      return null;
    }

    if (!client) {
      const configurationError = getSupabaseConfigurationError() ?? 'Cliente Supabase indisponivel.';
      setError(configurationError);
      return configurationError;
    }

    clearError();

    const email = input.email.trim().toLowerCase();
    const password = input.password;
    const username = normalizeUsername(input.username);
    const displayName = sanitizeDisplayName(input.displayName);
    const privacy = normalizePrivacy(input.privacy);

    const usernameValidation = validateUsername(username);
    if (usernameValidation) {
      setError(usernameValidation);
      return usernameValidation;
    }

    const displayNameValidation = validateDisplayName(displayName);
    if (displayNameValidation) {
      setError(displayNameValidation);
      return displayNameValidation;
    }

    if (!email || password.length < 6) {
      const credentialError = 'Informe um email valido e senha com pelo menos 6 caracteres.';
      setError(credentialError);
      return credentialError;
    }

    const { error: signUpError } = await client.auth.signUp({
      email,
      password,
      options: {
        data: {
          username,
          display_name: displayName,
          privacy,
        },
      },
    });

    if (signUpError) {
      const normalized = normalizeError(signUpError);
      setError(normalized);
      return normalized;
    }

    return null;
  }, [authEnabled, clearError, client]);

  const signOut = useCallback(async () => {
    if (!authEnabled || !client) {
      setSession(null);
      setUser(null);
      setProfile(null);
      setError(null);
      return;
    }

    const { error: signOutError } = await client.auth.signOut();
    if (signOutError) {
      setError(normalizeError(signOutError));
      return;
    }

    setSession(null);
    setUser(null);
    setProfile(null);
    setError(null);
  }, [authEnabled, client]);

  const updateProfile = useCallback(async (input: ProfileUpdateInput): Promise<string | null> => {
    if (!authEnabled) {
      return null;
    }

    if (!client || !user) {
      const missingContextError = 'Sessao de usuario indisponivel.';
      setError(missingContextError);
      return missingContextError;
    }

    clearError();

    const patch: Record<string, unknown> = {};

    if (typeof input.username === 'string') {
      const normalizedUsername = normalizeUsername(input.username);
      const usernameValidation = validateUsername(normalizedUsername);
      if (usernameValidation) {
        setError(usernameValidation);
        return usernameValidation;
      }
      patch.username = normalizedUsername;
    }

    if (typeof input.display_name === 'string') {
      const displayName = sanitizeDisplayName(input.display_name);
      const displayNameValidation = validateDisplayName(displayName);
      if (displayNameValidation) {
        setError(displayNameValidation);
        return displayNameValidation;
      }
      patch.display_name = displayName;
    }

    if (typeof input.bio === 'string') {
      const bio = sanitizeBio(input.bio);
      const bioValidation = validateBio(bio);
      if (bioValidation) {
        setError(bioValidation);
        return bioValidation;
      }
      patch.bio = bio;
    }

    if (input.privacy !== undefined) {
      patch.privacy = normalizePrivacy(input.privacy);
    }

    if (input.links !== undefined) {
      const linksValidation = validateLinks(input.links);
      if (linksValidation) {
        setError(linksValidation);
        return linksValidation;
      }

      patch.links = normalizeProfileLinks(input.links);
    }

    if (input.avatar_path !== undefined) {
      patch.avatar_path = input.avatar_path;
    }

    if (Object.keys(patch).length === 0) {
      return null;
    }

    const { error: updateError } = await client
      .from('profiles')
      .update(patch)
      .eq('id', user.id);

    if (updateError) {
      const normalized = normalizeError(updateError);
      setError(normalized);
      return normalized;
    }

    await loadProfileForUser(user);
    return null;
  }, [authEnabled, clearError, client, loadProfileForUser, user]);

  const uploadAvatar = useCallback(async (file: File): Promise<string | null> => {
    if (!authEnabled) {
      return null;
    }

    if (!client || !user) {
      const missingContextError = 'Sessao de usuario indisponivel.';
      setError(missingContextError);
      return missingContextError;
    }

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      const invalidTypeError = 'Formato invalido. Use JPG, PNG ou WEBP.';
      setError(invalidTypeError);
      return invalidTypeError;
    }

    if (file.size > MAX_AVATAR_SIZE_BYTES) {
      const maxSizeError = 'Arquivo muito grande. Limite de 5MB.';
      setError(maxSizeError);
      return maxSizeError;
    }

    const extension = file.type === 'image/png'
      ? 'png'
      : file.type === 'image/webp'
        ? 'webp'
        : 'jpg';

    const avatarPath = `${user.id}/avatar.${extension}`;

    const { error: uploadError } = await client
      .storage
      .from('avatars')
      .upload(avatarPath, file, {
        upsert: true,
        contentType: file.type,
        cacheControl: '3600',
      });

    if (uploadError) {
      const normalized = normalizeError(uploadError);
      setError(normalized);
      return normalized;
    }

    return await updateProfile({ avatar_path: avatarPath });
  }, [authEnabled, client, updateProfile, user]);

  useEffect(() => {
    if (!authEnabled || !authConfigured || !client) {
      return;
    }

    let active = true;

    const syncFromSession = async (nextSession: Session | null) => {
      if (!active) {
        return;
      }

      setSession(nextSession);
      const nextUser = nextSession?.user ?? null;
      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      await loadProfileForUser(nextUser);
      if (active) {
        setLoading(false);
      }
    };

    const bootstrap = async () => {
      setLoading(true);
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError && active) {
        setError(normalizeError(sessionError));
      }

      await syncFromSession(data.session);
    };

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      void syncFromSession(nextSession);
    });

    void bootstrap();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [authConfigured, authEnabled, client, loadProfileForUser]);

  const contextValue = useMemo<AuthContextValue>(() => ({
    session,
    user,
    profile,
    loading,
    error,
    authEnabled,
    authConfigured,
    signIn,
    signUp,
    signOut,
    refreshProfile,
    updateProfile,
    uploadAvatar,
    clearError,
  }), [
    authConfigured,
    authEnabled,
    clearError,
    error,
    loading,
    profile,
    refreshProfile,
    session,
    signIn,
    signOut,
    signUp,
    updateProfile,
    uploadAvatar,
    user,
  ]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}
