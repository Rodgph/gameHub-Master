import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAuth } from '../AuthContext';
import type { PrivacyOption, ProfileLinks, ProfileUpdateInput } from '../types';
import { normalizeUsername, usernameFromEmail } from '../validation';
import styles from './AuthForms.module.css';
import modalStyles from './ProfileEditor.module.css';

interface ProfileEditorProps {
  mode?: 'setup' | 'modal';
  onClose?: () => void;
}

interface ProfileFormState {
  username: string;
  displayName: string;
  bio: string;
  privacy: PrivacyOption;
  links: ProfileLinks;
}

const LINK_FIELDS: Array<{ key: keyof ProfileLinks; label: string; placeholder: string }> = [
  { key: 'twitch', label: 'Twitch', placeholder: 'twitch.tv/seu-canal' },
  { key: 'youtube', label: 'YouTube', placeholder: 'youtube.com/@seucanal' },
  { key: 'discord', label: 'Discord', placeholder: 'discord.gg/seuservidor' },
  { key: 'steam', label: 'Steam', placeholder: 'steamcommunity.com/id/seuperfil' },
  { key: 'x', label: 'X', placeholder: 'x.com/seuuser' },
  { key: 'website', label: 'Website', placeholder: 'seusite.com' },
];

function normalizeLinksForForm(links: ProfileLinks | undefined): ProfileLinks {
  return {
    twitch: links?.twitch ?? '',
    youtube: links?.youtube ?? '',
    discord: links?.discord ?? '',
    steam: links?.steam ?? '',
    x: links?.x ?? '',
    website: links?.website ?? '',
  };
}

function initialStateFromProfile(
  profile: ReturnType<typeof useAuth>['profile'],
  user: ReturnType<typeof useAuth>['user'],
): ProfileFormState {
  const fallbackDisplay = user?.email ? usernameFromEmail(user.email) : '';
  const fallbackUsername = user?.email ? normalizeUsername(usernameFromEmail(user.email)) : '';

  return {
    username: profile?.username ?? fallbackUsername,
    displayName: profile?.display_name ?? fallbackDisplay,
    bio: profile?.bio ?? '',
    privacy: profile?.privacy ?? 'public',
    links: normalizeLinksForForm(profile?.links),
  };
}

export default function ProfileEditor({ mode = 'modal', onClose }: ProfileEditorProps) {
  const {
    clearError,
    error,
    profile,
    updateProfile,
    uploadAvatar,
    user,
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [form, setForm] = useState<ProfileFormState>(() => initialStateFromProfile(profile, user));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const avatarUrl = profile?.avatar_url ?? null;

  const handleLinkChange = (key: keyof ProfileLinks, value: string) => {
    setForm((current) => ({
      ...current,
      links: {
        ...current.links,
        [key]: value,
      },
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearError();
    setLocalError(null);
    setSuccessMessage(null);
    setSaving(true);

    const patch: ProfileUpdateInput = {
      username: form.username,
      display_name: form.displayName,
      bio: form.bio,
      privacy: form.privacy,
      links: form.links,
    };

    const updateError = await updateProfile(patch);

    if (updateError) {
      setLocalError(updateError);
    } else {
      setSuccessMessage('Perfil atualizado com sucesso.');
    }

    setSaving(false);
  };

  const handleAvatarSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    clearError();
    setLocalError(null);
    setSuccessMessage(null);
    setUploading(true);

    const uploadError = await uploadAvatar(file);
    if (uploadError) {
      setLocalError(uploadError);
    } else {
      setSuccessMessage('Avatar atualizado com sucesso.');
    }

    event.target.value = '';
    setUploading(false);
  };

  return (
    <div className={mode === 'modal' ? modalStyles.modal : modalStyles.setupBlock}>
      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Avatar</h2>
          <div className={styles.avatarRow}>
            {avatarUrl ? (
              <img className={styles.avatarPreview} src={avatarUrl} alt="Avatar" />
            ) : (
              <div className={styles.avatarFallback}>Sem avatar</div>
            )}
            <div className={styles.buttonRow}>
              <button
                type="button"
                className={styles.fileButton}
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? 'Enviando...' : 'Enviar avatar'}
              </button>
              <input
                ref={fileInputRef}
                className={styles.hiddenInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarSelect}
              />
            </div>
          </div>
          <p className={styles.hint}>Formato: JPG, PNG ou WEBP ate 5MB.</p>
        </div>

        <div className={styles.inlineFields}>
          <label className={styles.label}>
            @Username
            <input
              className={styles.input}
              type="text"
              value={form.username}
              onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
              required
            />
          </label>
          <label className={styles.label}>
            Nome exibido
            <input
              className={styles.input}
              type="text"
              value={form.displayName}
              onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))}
              required
            />
          </label>
        </div>

        <label className={styles.label}>
          Bio
          <textarea
            className={styles.textarea}
            value={form.bio}
            onChange={(event) => setForm((current) => ({ ...current, bio: event.target.value.slice(0, 160) }))}
            maxLength={160}
          />
          <span className={styles.counter}>{`${form.bio.length}/160`}</span>
        </label>

        <label className={styles.label}>
          Privacidade
          <select
            className={styles.select}
            value={form.privacy}
            onChange={(event) => setForm((current) => ({
              ...current,
              privacy: event.target.value === 'private' ? 'private' : 'public',
            }))}
          >
            <option value="public">Publico</option>
            <option value="private">Privado</option>
          </select>
        </label>

        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Links sociais</h2>
          {LINK_FIELDS.map((field) => (
            <label key={field.key} className={styles.label}>
              {field.label}
              <input
                className={styles.input}
                type="text"
                value={form.links[field.key] ?? ''}
                onChange={(event) => handleLinkChange(field.key, event.target.value)}
                placeholder={field.placeholder}
              />
            </label>
          ))}
        </div>

        {localError || error ? <p className={styles.error}>{localError ?? error}</p> : null}
        {successMessage ? <p className={styles.success}>{successMessage}</p> : null}

        <div className={styles.buttonRow}>
          <button className={styles.submit} type="submit" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar perfil'}
          </button>
          {mode === 'modal' && onClose ? (
            <button className={styles.close} type="button" onClick={onClose}>
              Fechar
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
