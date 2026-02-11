import { useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import LoginForm from './components/LoginForm';
import ProfileEditor from './components/ProfileEditor';
import SignUpForm from './components/SignUpForm';
import styles from './AuthGate.module.css';

interface AuthGateProps {
  children: ReactNode;
}

type AuthMode = 'login' | 'signup';

export default function AuthGate({ children }: AuthGateProps) {
  const {
    authEnabled,
    authConfigured,
    error,
    loading,
    user,
    profile,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');

  if (!authEnabled) {
    return <>{children}</>;
  }

  if (!authConfigured) {
    return (
      <main className={styles.authRoot}>
        <section className={styles.authCard}>
          <h1 className={styles.title}>Configuração incompleta</h1>
          <p className={styles.subtitle}>
            Defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` para ativar autenticação.
          </p>
          {error ? <p className={styles.error}>{error}</p> : null}
        </section>
      </main>
    );
  }

  if (loading) {
    return (
      <main className={styles.authRoot}>
        <section className={styles.authCard}>
          <h1 className={styles.title}>Carregando sessão</h1>
          <p className={styles.subtitle}>Aguarde enquanto validamos seu acesso.</p>
        </section>
      </main>
    );
  }

  if (!user) {
    return (
      <main className={styles.authRoot}>
        <section className={styles.authCard}>
          <div className={styles.tabRow}>
            <button
              type="button"
              className={mode === 'login' ? styles.tabActive : styles.tab}
              onClick={() => setMode('login')}
            >
              Entrar
            </button>
            <button
              type="button"
              className={mode === 'signup' ? styles.tabActive : styles.tab}
              onClick={() => setMode('signup')}
            >
              Criar conta
            </button>
          </div>

          {mode === 'login'
            ? <LoginForm onSwitchToSignUp={() => setMode('signup')} />
            : <SignUpForm onSwitchToLogin={() => setMode('login')} />}

          {error ? <p className={styles.error}>{error}</p> : null}
        </section>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className={styles.authRoot}>
        <section className={styles.authCardWide}>
          <h1 className={styles.title}>Complete seu perfil</h1>
          <p className={styles.subtitle}>Finalize os dados básicos para continuar.</p>
          <ProfileEditor mode="setup" />
        </section>
      </main>
    );
  }

  return <>{children}</>;
}

