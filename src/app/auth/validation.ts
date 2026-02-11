import type { PrivacyOption, ProfileLinkKey, ProfileLinks } from './types';

export const USERNAME_REGEX = /^[a-z][a-z0-9_.]{2,23}$/;
export const DISPLAY_NAME_MAX_LENGTH = 40;
export const BIO_MAX_LENGTH = 160;

const LINK_KEYS: ProfileLinkKey[] = ['twitch', 'youtube', 'discord', 'steam', 'x', 'website'];

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@+/, '').toLowerCase();
}

export function validateUsername(value: string): string | null {
  const normalized = normalizeUsername(value);
  if (!USERNAME_REGEX.test(normalized)) {
    return 'Username deve começar com letra e ter 3-24 caracteres (a-z, 0-9, _ ou .).';
  }

  return null;
}

export function sanitizeDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function validateDisplayName(value: string): string | null {
  const displayName = sanitizeDisplayName(value);
  if (displayName.length < 2 || displayName.length > DISPLAY_NAME_MAX_LENGTH) {
    return `Display name deve ter entre 2 e ${DISPLAY_NAME_MAX_LENGTH} caracteres.`;
  }

  return null;
}

export function sanitizeBio(value: string): string {
  return value.trim().slice(0, BIO_MAX_LENGTH);
}

export function validateBio(value: string): string | null {
  if (value.length > BIO_MAX_LENGTH) {
    return `Bio deve ter no máximo ${BIO_MAX_LENGTH} caracteres.`;
  }

  return null;
}

export function sanitizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateLinks(rawLinks: ProfileLinks): string | null {
  for (const key of LINK_KEYS) {
    const rawValue = rawLinks[key];
    if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
      continue;
    }

    if (!sanitizeUrl(rawValue)) {
      return `URL inválida em ${key}.`;
    }
  }

  return null;
}

export function normalizeProfileLinks(rawLinks: ProfileLinks): ProfileLinks {
  const links: ProfileLinks = {};

  for (const key of LINK_KEYS) {
    const rawValue = rawLinks[key];
    if (typeof rawValue !== 'string') {
      continue;
    }

    const sanitized = sanitizeUrl(rawValue);
    if (sanitized) {
      links[key] = sanitized;
    }
  }

  return links;
}

export function normalizePrivacy(value: string): PrivacyOption {
  return value === 'private' ? 'private' : 'public';
}

export function usernameFromEmail(email: string | null | undefined): string {
  if (typeof email !== 'string') {
    return '';
  }

  const [prefix] = email.split('@');
  return normalizeUsername(prefix ?? '');
}

