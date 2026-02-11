import type { Session, User } from '@supabase/supabase-js';

export type PrivacyOption = 'public' | 'private';
export type ProfileRole = 'user' | 'admin';
export type ProfileLinkKey = 'twitch' | 'youtube' | 'discord' | 'steam' | 'x' | 'website';

export interface ProfileLinks {
  twitch?: string;
  youtube?: string;
  discord?: string;
  steam?: string;
  x?: string;
  website?: string;
}

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_url: string | null;
  bio: string;
  links: ProfileLinks;
  privacy: PrivacyOption;
  role: ProfileRole;
  created_at: string;
  updated_at: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  displayName: string;
  privacy: PrivacyOption;
}

export interface ProfileUpdateInput {
  username?: string;
  display_name?: string;
  avatar_path?: string | null;
  bio?: string;
  links?: ProfileLinks;
  privacy?: PrivacyOption;
}

export interface AuthSessionState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  authEnabled: boolean;
  authConfigured: boolean;
}

export interface AuthContextActions {
  signIn: (input: SignInInput) => Promise<string | null>;
  signUp: (input: SignUpInput) => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (input: ProfileUpdateInput) => Promise<string | null>;
  uploadAvatar: (file: File) => Promise<string | null>;
  clearError: () => void;
}

export type AuthContextValue = AuthSessionState & AuthContextActions;

