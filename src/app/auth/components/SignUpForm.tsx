import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../AuthContext';
import type { PrivacyOption } from '../types';
import styles from './AuthForms.module.css';

interface SignUpFormProps {
  onSwitchToLogin: () => void;
}

const RATE_LIMIT_COOLDOWN_MS = 60_000;

export default function SignUpForm({ onSwitchToLogin }: SignUpFormProps) {
  const { clearError, error, signUp } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [privacy, setPrivacy] = useState<PrivacyOption>('public');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cooldownRemaining = cooldownUntil === null
    ? 0
    : Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));

  useEffect(() => {
    if (!cooldownUntil) {
      return;
    }

    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);

    return () => window.clearInterval(timerId);
  }, [cooldownUntil]);

  useEffect(() => {
    if (!cooldownUntil || cooldownRemaining > 0) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setCooldownUntil(null);
    }, 0);

    return () => window.clearTimeout(timerId);
  }, [cooldownRemaining, cooldownUntil]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (cooldownRemaining > 0) {
      return;
    }

    clearError();
    setLocalError(null);
    setSubmitting(true);

    const signUpError = await signUp({
      email,
      password,
      username,
      displayName,
      privacy,
    });

    if (signUpError) {
      setLocalError(signUpError);

      if (signUpError.toLowerCase().includes('limite de envio de email excedido')) {
        const timestamp = Date.now();
        setNowMs(timestamp);
        setCooldownUntil(timestamp + RATE_LIMIT_COOLDOWN_MS);
      }
    }

    setSubmitting(false);
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <label className={styles.label}>
        Email
        <input
          className={styles.input}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          required
        />
      </label>

      <label className={styles.label}>
        Senha
        <input
          className={styles.input}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          minLength={6}
          required
        />
      </label>

      <div className={styles.inlineFields}>
        <label className={styles.label}>
          @Username
          <input
            className={styles.input}
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="ex.: gamehub_player"
            required
          />
        </label>

        <label className={styles.label}>
          Nome exibido
          <input
            className={styles.input}
            type="text"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="Seu nome"
            required
          />
        </label>
      </div>

      <div className={styles.privacyRow}>
        <span>Privacidade:</span>
        <label className={styles.privacyOption}>
          <input
            type="radio"
            name="signup-privacy"
            checked={privacy === 'public'}
            onChange={() => setPrivacy('public')}
          />
          Público
        </label>
        <label className={styles.privacyOption}>
          <input
            type="radio"
            name="signup-privacy"
            checked={privacy === 'private'}
            onChange={() => setPrivacy('private')}
          />
          Privado
        </label>
      </div>

      {localError || error ? <p className={styles.error}>{localError ?? error}</p> : null}

      <button className={styles.submit} type="submit" disabled={submitting || cooldownRemaining > 0}>
        {submitting
          ? 'Criando conta...'
          : cooldownRemaining > 0
            ? `Aguarde ${cooldownRemaining}s`
            : 'Criar conta'}
      </button>

      <p className={styles.hint}>Já possui conta?</p>
      <button className={styles.linkButton} type="button" onClick={onSwitchToLogin}>
        Entrar
      </button>
    </form>
  );
}

