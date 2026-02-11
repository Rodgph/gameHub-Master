import { useState, type FormEvent } from 'react';
import { useAuth } from '../AuthContext';
import styles from './AuthForms.module.css';

interface LoginFormProps {
  onSwitchToSignUp: () => void;
}

export default function LoginForm({ onSwitchToSignUp }: LoginFormProps) {
  const { clearError, error, signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setLocalError(null);
    clearError();
    setSubmitting(true);

    const signInError = await signIn({ email, password });
    if (signInError) {
      setLocalError(signInError);
    }

    setSubmitting(false);
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <label className={styles.label}>
        <input
          className={styles.input}
          type="email"
          placeholder="Email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          required
        />
      </label>

      <label className={styles.label}>
        <input
          className={styles.input}
          type="password"
          placeholder="Senha"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
      </label>

      {localError || error ? <p className={styles.error}>{localError ?? error}</p> : null}

      <button className={styles.submit} type="submit" disabled={submitting}>
        {submitting ? 'Entrando...' : 'Entrar'}
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <p className={styles.hint}>Ainda não tem conta?</p>
        <button className={styles.linkButton} type="button" onClick={onSwitchToSignUp}>
          Criar conta
        </button>
      </div>
    </form>
  );
}

