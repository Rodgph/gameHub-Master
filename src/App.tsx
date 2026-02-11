import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { useCallback, useEffect, useState } from 'react';
import GameHub from './app/GameHub';
import WidgetShell from './app/WidgetShell';
import AuthGate from './app/auth/AuthGate';
import { useAuth } from './app/auth/AuthContext';
import { AuthProvider } from './app/auth/AuthProvider';
import ProfileEditor from './app/auth/components/ProfileEditor';
import SearchAllOverlay from './app/components/SearchAllOverlay';
import type { ModuleMode, ModuleType } from './app/domain/moduleTypes';
import { emitSearchAllCommand, type SearchAllProfileSummary } from './app/searchAllEvents';
import gateStyles from './app/auth/AuthGate.module.css';
import { isWidgetViewFromSearch } from './app/widgetRuntime';

const LEGACY_DROP_EVENT = 'tauri://file-drop';
const LEGACY_HOVER_EVENT = 'tauri://file-drop-hover';
const LEGACY_CANCEL_EVENT = 'tauri://file-drop-cancelled';

function WidgetAuthMessage({ title, description }: { title: string; description: string }) {
  return (
    <main className={gateStyles.authRoot}>
      <section className={gateStyles.authCard}>
        <h1 className={gateStyles.title}>{title}</h1>
        <p className={gateStyles.subtitle}>{description}</p>
      </section>
    </main>
  );
}

function AppContent() {
  const { authEnabled, loading, signOut, user } = useAuth();
  const widgetView = isWidgetViewFromSearch(window.location.search);
  const searchAvailable = !authEnabled || Boolean(user);

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [searchAllOpen, setSearchAllOpen] = useState(false);
  const searchAllVisible = searchAllOpen && !widgetView && searchAvailable;

  const handleAddModuleFromSearch = useCallback((moduleType: ModuleType, mode: ModuleMode) => {
    emitSearchAllCommand({
      type: 'add-module',
      moduleType,
      mode,
    });

    setSearchAllOpen(false);
  }, []);

  const handleOpenProfileFromSearch = useCallback((profile: SearchAllProfileSummary) => {
    emitSearchAllCommand({
      type: 'open-feed-profile',
      profile,
    });

    setSearchAllOpen(false);
  }, []);

  useEffect(() => {
    if (widgetView || !searchAvailable) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const isSpace = event.code === 'Space' || event.key === ' ';
      const isShortcut = event.ctrlKey && event.altKey && isSpace;

      if (!isShortcut || event.repeat) {
        return;
      }

      event.preventDefault();
      setSearchAllOpen((current) => !current);
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [searchAvailable, widgetView]);

  if (widgetView) {
    if (!authEnabled) {
      return <WidgetShell />;
    }

    if (loading) {
      return (
        <WidgetAuthMessage
          title="Validando sessão"
          description="Aguarde enquanto confirmamos seu login."
        />
      );
    }

    if (!user) {
      return (
        <WidgetAuthMessage
          title="Login necessário"
          description="Faça login na janela principal para usar widgets."
        />
      );
    }

    return <WidgetShell />;
  }

  return (
    <>
      <AuthGate>
        <GameHub
          userId={user?.id ?? 'anonymous'}
          onEditProfile={() => {
            if (authEnabled) {
              setProfileModalOpen(true);
              setSearchAllOpen(false);
            }
          }}
          onSignOut={() => {
            setSearchAllOpen(false);
            return signOut();
          }}
        />
      </AuthGate>

      {authEnabled && profileModalOpen && user ? (
        <ProfileEditor
          mode="modal"
          onClose={() => setProfileModalOpen(false)}
        />
      ) : null}

      {!widgetView && searchAvailable ? (
        <SearchAllOverlay
          open={searchAllVisible}
          showAccountActions={authEnabled && Boolean(user)}
          onClose={() => setSearchAllOpen(false)}
          onEditProfile={() => {
            if (!authEnabled || !user) {
              return;
            }

            setProfileModalOpen(true);
            setSearchAllOpen(false);
          }}
          onSignOut={() => {
            setSearchAllOpen(false);
            void signOut();
          }}
          onAddModule={handleAddModuleFromSearch}
          onOpenProfile={handleOpenProfileFromSearch}
        />
      ) : null}
    </>
  );
}

function App() {
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    if (!('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) {
      return;
    }

    const webviewWindow = getCurrentWebviewWindow();
    const unlistenList: UnlistenFn[] = [];
    let active = true;

    const registerUnlisten = (unlisten: UnlistenFn) => {
      if (active) {
        unlistenList.push(unlisten);
      } else {
        unlisten();
      }
    };

    const setup = async () => {
      registerUnlisten(
        await webviewWindow.listen<unknown>(LEGACY_DROP_EVENT, ({ payload }) => {
          if (active) {
            console.log('[DND Probe] tauri://file-drop payload:', payload);
          }
        }),
      );

      registerUnlisten(
        await webviewWindow.listen<unknown>(LEGACY_HOVER_EVENT, ({ payload }) => {
          if (active) {
            console.log('[DND Probe] tauri://file-drop-hover payload:', payload);
          }
        }),
      );

      registerUnlisten(
        await webviewWindow.listen<unknown>(LEGACY_CANCEL_EVENT, ({ payload }) => {
          if (active) {
            console.log('[DND Probe] tauri://file-drop-cancelled payload:', payload);
          }
        }),
      );

      registerUnlisten(
        await webviewWindow.onDragDropEvent((event) => {
          if (!active) {
            return;
          }

          if (event.payload.type === 'over') {
            console.log('[DND Probe] tauri://file-drop-hover payload:', event.payload);
            return;
          }

          if (event.payload.type === 'drop') {
            console.log('[DND Probe] tauri://file-drop payload:', event.payload);
            return;
          }

          if (event.payload.type === 'leave') {
            console.log('[DND Probe] tauri://file-drop-cancelled payload:', event.payload);
          }
        }),
      );
    };

    void setup();

    return () => {
      active = false;
      unlistenList.forEach((unlisten) => {
        unlisten();
      });
    };
  }, []);

  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;

