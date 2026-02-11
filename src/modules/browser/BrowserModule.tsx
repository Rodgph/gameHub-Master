import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Webview } from '@tauri-apps/api/webview';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTauriRuntime } from '../../app/widgetRuntime';
import type { ModuleComponentProps } from '../types';
import styles from './BrowserModule.module.css';

type BrowserPanel = 'downloads' | 'config' | null;
type DockPosition = 'top' | 'bottom' | 'left' | 'right';

interface UndockPosition {
  x: number;
  y: number;
}

interface BrowserState {
  history: string[];
  historyIndex: number;
  homeUrl: string;
  panel: BrowserPanel;
  isDocked: boolean;
  dockPosition: DockPosition;
  undockPosition: UndockPosition | null;
}

const DEFAULT_HOME_URL = 'https://www.google.com';
const KNOWN_FRAME_BLOCKED_HOSTS = ['store.steampowered.com'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeUrl(raw: string): string {
  const value = raw.trim();
  if (!value) {
    return DEFAULT_HOME_URL;
  }

  if (value.startsWith('http://') || value.startsWith('https://')) {
    return value;
  }

  return `https://${value}`;
}

function getUrlHost(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isKnownIframeBlockedUrl(rawUrl: string): boolean {
  const host = getUrlHost(rawUrl);
  if (!host) {
    return false;
  }

  return KNOWN_FRAME_BLOCKED_HOSTS.some((blockedHost) => host === blockedHost || host.endsWith(`.${blockedHost}`));
}

function readHistory(value: unknown, fallbackUrl: string): string[] {
  if (!Array.isArray(value)) {
    return [fallbackUrl];
  }

  const items = value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => normalizeUrl(entry));

  return items.length > 0 ? items : [fallbackUrl];
}

function readPanel(value: unknown): BrowserPanel {
  if (value === 'downloads' || value === 'config') {
    return value;
  }
  return null;
}

function readDockPosition(value: unknown): DockPosition {
  if (value === 'top' || value === 'bottom' || value === 'left' || value === 'right') {
    return value;
  }

  return 'top';
}

function readUndockPosition(value: unknown): UndockPosition | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (typeof candidate.x !== 'number' || !Number.isFinite(candidate.x)) {
    return null;
  }
  if (typeof candidate.y !== 'number' || !Number.isFinite(candidate.y)) {
    return null;
  }

  return {
    x: Math.round(candidate.x),
    y: Math.round(candidate.y),
  };
}

function createInitialState(config: Record<string, unknown>): BrowserState {
  const homeUrl = normalizeUrl(typeof config.homeUrl === 'string' ? config.homeUrl : DEFAULT_HOME_URL);
  const activeUrl = normalizeUrl(typeof config.url === 'string' ? config.url : homeUrl);
  const history = readHistory(config.history, activeUrl);
  let historyIndex = typeof config.historyIndex === 'number' && Number.isFinite(config.historyIndex)
    ? clamp(Math.round(config.historyIndex), 0, history.length - 1)
    : history.length - 1;

  if (history[historyIndex] !== activeUrl) {
    history.push(activeUrl);
    historyIndex = history.length - 1;
  }

  return {
    history,
    historyIndex,
    homeUrl,
    panel: readPanel(config.browserPanel),
    isDocked: typeof config.isDocked === 'boolean' ? config.isDocked : true,
    dockPosition: readDockPosition(config.dockPosition),
    undockPosition: readUndockPosition(config.undockPosition),
  };
}

function buildBrowserConfigPatch(state: BrowserState): Record<string, unknown> {
  return {
    url: state.history[state.historyIndex] ?? state.homeUrl,
    history: state.history,
    historyIndex: state.historyIndex,
    homeUrl: state.homeUrl,
    browserPanel: state.panel,
    isDocked: state.isDocked,
    dockPosition: state.dockPosition,
    undockPosition: state.undockPosition,
  };
}

function rectToNativeBounds(rect: DOMRect): { x: number; y: number; width: number; height: number } {
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
}

function formatErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return error;
  }

  if (typeof error === 'object' && error !== null) {
    const candidate = error as { message?: unknown; payload?: unknown };
    if (typeof candidate.message === 'string') {
      return candidate.message;
    }
    if (typeof candidate.payload === 'string') {
      return candidate.payload;
    }
  }

  return 'erro desconhecido';
}

function isWebviewNotFoundError(error: unknown): boolean {
  return formatErrorMessage(error).toLowerCase().includes('webview not found');
}

async function waitNativeWebviewCreated(webview: Webview): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finishResolve = () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve();
    };
    const finishReject = (reason: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(reason);
    };

    void webview.once('tauri://created', () => finishResolve());
    void webview.once('tauri://error', (event) => finishReject(event));
  });
}

export function BrowserModule({ instance, onConfigChange }: ModuleComponentProps) {
  const tauriRuntime = useMemo(() => isTauriRuntime(), []);
  const webviewLabel = useMemo(() => `browser-native-${instance.id}`, [instance.id]);
  const viewportHostRef = useRef<HTMLDivElement | null>(null);
  const webFrameRef = useRef<HTMLIFrameElement | null>(null);
  const nativeWebviewRef = useRef<Webview | null>(null);
  const nativeWebviewReadyRef = useRef(false);
  const webviewSessionRef = useRef(0);
  const onConfigChangeRef = useRef(onConfigChange);

  const [browserState, setBrowserState] = useState<BrowserState>(() => createInitialState(instance.config));
  const [urlInputValue, setUrlInputValue] = useState(
    browserState.history[browserState.historyIndex] ?? browserState.homeUrl,
  );
  const [homeInputValue, setHomeInputValue] = useState(browserState.homeUrl);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [webFrameError, setWebFrameError] = useState<string | null>(null);

  const currentUrl = browserState.history[browserState.historyIndex] ?? browserState.homeUrl;
  const canGoBack = browserState.historyIndex > 0;
  const canGoForward = browserState.historyIndex < browserState.history.length - 1;
  const iframeBlockedByPolicy = useMemo(
    () => !tauriRuntime && isKnownIframeBlockedUrl(currentUrl),
    [tauriRuntime, currentUrl],
  );

  const openInNewTab = useCallback(() => {
    window.open(currentUrl, '_blank', 'noopener,noreferrer');
  }, [currentUrl]);

  useEffect(() => {
    setUrlInputValue(currentUrl);
  }, [currentUrl]);

  useEffect(() => {
    setHomeInputValue(browserState.homeUrl);
  }, [browserState.homeUrl]);

  useEffect(() => {
    onConfigChangeRef.current = onConfigChange;
  }, [onConfigChange]);

  useEffect(() => {
    onConfigChangeRef.current(buildBrowserConfigPatch(browserState));
  }, [browserState]);

  const updateBrowserState = useCallback((updater: (current: BrowserState) => BrowserState) => {
    setBrowserState((current) => {
      const next = updater(current);
      return next === current ? current : next;
    });
  }, []);

  const navigateTo = useCallback((rawUrl: string) => {
    const nextUrl = normalizeUrl(rawUrl);
    setUrlInputValue(nextUrl);

    updateBrowserState((current) => {
      const currentActiveUrl = current.history[current.historyIndex] ?? current.homeUrl;
      if (currentActiveUrl === nextUrl) {
        return current;
      }

      const historyHead = current.history.slice(0, current.historyIndex + 1);
      const nextHistory = [...historyHead, nextUrl];
      return {
        ...current,
        history: nextHistory,
        historyIndex: nextHistory.length - 1,
      };
    });
  }, [updateBrowserState]);

  const goBack = useCallback(() => {
    updateBrowserState((current) => {
      if (current.historyIndex <= 0) {
        return current;
      }
      return {
        ...current,
        historyIndex: current.historyIndex - 1,
      };
    });
  }, [updateBrowserState]);

  const goForward = useCallback(() => {
    updateBrowserState((current) => {
      if (current.historyIndex >= current.history.length - 1) {
        return current;
      }
      return {
        ...current,
        historyIndex: current.historyIndex + 1,
      };
    });
  }, [updateBrowserState]);

  const goHome = useCallback(() => {
    navigateTo(browserState.homeUrl);
  }, [browserState.homeUrl, navigateTo]);

  const togglePanel = useCallback((panel: Exclude<BrowserPanel, null>) => {
    updateBrowserState((current) => ({
      ...current,
      panel: current.panel === panel ? null : panel,
    }));
  }, [updateBrowserState]);

  const saveHomeUrl = useCallback(() => {
    const nextHomeUrl = normalizeUrl(homeInputValue);
    setHomeInputValue(nextHomeUrl);
    updateBrowserState((current) => ({
      ...current,
      homeUrl: nextHomeUrl,
    }));
  }, [homeInputValue, updateBrowserState]);

  const useCurrentAsHome = useCallback(() => {
    setHomeInputValue(currentUrl);
    updateBrowserState((current) => ({
      ...current,
      homeUrl: current.history[current.historyIndex] ?? current.homeUrl,
    }));
  }, [currentUrl, updateBrowserState]);

  const detectDockPosition = useCallback((): 'top' | 'bottom' | 'left' | 'right' => {
    if (!viewportHostRef.current) return 'top';

    const rect = viewportHostRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Se está no topo ou baixo (height 50px, width 100%)
    if (rect.height <= 60 && rect.width >= viewportWidth * 0.9) {
      return rect.top <= 100 ? 'top' : 'bottom';
    }

    // Se está na lateral esquerda ou direita
    if (rect.width <= 60 && rect.height >= viewportHeight * 0.9) {
      return rect.left <= 100 ? 'left' : 'right';
    }

    return 'top';
  }, []);

  const fillNavSpace = useCallback(() => {
    const dockPos = detectDockPosition();
    updateBrowserState((current) => {
      if (current.dockPosition === dockPos) {
        return current;
      }
      return {
        ...current,
        dockPosition: dockPos,
      };
    });
  }, [detectDockPosition, updateBrowserState]);

  const toggleDock = useCallback(() => {
    updateBrowserState((current) => {
      const nextIsDocked = !current.isDocked;

      if (nextIsDocked) {
        // Dockar - voltar para posição original
        return {
          ...current,
          isDocked: true,
          undockPosition: null,
        };
      } else {
        // Undock - salvar posição atual e permitir movimento livre
        const host = viewportHostRef.current;
        if (host) {
          const rect = host.getBoundingClientRect();
          return {
            ...current,
            isDocked: false,
            undockPosition: {
              x: rect.left,
              y: rect.top,
            },
          };
        }
      }
      return current;
    });
  }, [updateBrowserState]);

  const moveUndocked = useCallback((direction: 'up' | 'down' | 'left' | 'right') => {
    updateBrowserState((current) => {
      if (current.isDocked || !current.undockPosition) {
        return current;
      }

      const step = 50;
      let newX = current.undockPosition.x;
      let newY = current.undockPosition.y;

      switch (direction) {
        case 'up':
          newY = Math.max(0, current.undockPosition.y - step);
          break;
        case 'down':
          newY = current.undockPosition.y + step;
          break;
        case 'left':
          newX = Math.max(0, current.undockPosition.x - step);
          break;
        case 'right':
          newX = current.undockPosition.x + step;
          break;
      }

      return {
        ...current,
        undockPosition: {
          x: newX,
          y: newY,
        },
      };
    });
  }, [updateBrowserState]);

  const syncNativeBounds = useCallback(async () => {
    if (!tauriRuntime) {
      return;
    }

    const webview = nativeWebviewRef.current;
    const host = viewportHostRef.current;
    if (!webview || !host || !nativeWebviewReadyRef.current) {
      return;
    }

    const bounds = rectToNativeBounds(host.getBoundingClientRect());
    const x = !browserState.isDocked && browserState.undockPosition
      ? browserState.undockPosition.x
      : bounds.x;
    const y = !browserState.isDocked && browserState.undockPosition
      ? browserState.undockPosition.y
      : bounds.y;

    await Promise.all([
      webview.setPosition(new LogicalPosition(x, y)),
      webview.setSize(new LogicalSize(bounds.width, bounds.height)),
      webview.show(),
    ]).catch((error) => {
      if (isWebviewNotFoundError(error)) {
        nativeWebviewReadyRef.current = false;
        return;
      }
      console.error('[BrowserModule] Falha ao reposicionar webview nativa', error);
    });
  }, [tauriRuntime, browserState.isDocked, browserState.undockPosition]);

  const recreateNativeWebview = useCallback(async (url: string) => {
    if (!tauriRuntime) {
      return;
    }

    const host = viewportHostRef.current;
    if (!host) {
      return;
    }

    const session = webviewSessionRef.current + 1;
    webviewSessionRef.current = session;
    nativeWebviewReadyRef.current = false;
    setNativeError(null);

    const previous = nativeWebviewRef.current;
    nativeWebviewRef.current = null;
    if (previous) {
      await previous.close().catch(() => undefined);
    }

    const bounds = rectToNativeBounds(host.getBoundingClientRect());
    const appWindow = getCurrentWindow();
    const sessionLabel = `${webviewLabel}-${session}`;
    const existing = await Webview.getByLabel(sessionLabel);
    if (existing) {
      await existing.close().catch(() => undefined);
    }
    let webview: Webview;
    try {
      webview = new Webview(appWindow, sessionLabel, {
        url,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        focus: true,
      });
    } catch (error) {
      const message = formatErrorMessage(error);
      setNativeError(message);
      console.error('[BrowserModule] Falha ao instanciar webview nativa', error);
      return;
    }

    try {
      await waitNativeWebviewCreated(webview);
    } catch (error) {
      if (webviewSessionRef.current !== session) {
        await webview.close().catch(() => undefined);
        return;
      }

      const message = formatErrorMessage(error);
      setNativeError(message);
      console.error('[BrowserModule] Erro ao criar webview nativa', error);
      await webview.close().catch(() => undefined);
      return;
    }

    if (webviewSessionRef.current !== session) {
      await webview.close().catch(() => undefined);
      return;
    }

    nativeWebviewRef.current = webview;
    nativeWebviewReadyRef.current = true;

    await syncNativeBounds();
  }, [syncNativeBounds, tauriRuntime, webviewLabel]);

  useEffect(() => {
    if (!tauriRuntime) {
      return;
    }

    void recreateNativeWebview(currentUrl);
  }, [currentUrl, recreateNativeWebview, tauriRuntime]);

  useEffect(() => {
    if (tauriRuntime) {
      return;
    }
    if (iframeBlockedByPolicy) {
      setWebFrameError('Site bloqueia abertura em iframe (CSP/X-Frame-Options)');
      return;
    }
    setWebFrameError(null);
  }, [currentUrl, iframeBlockedByPolicy, tauriRuntime]);

  const inspectWebFrameLoad = useCallback(() => {
    const frame = webFrameRef.current;
    if (!frame) {
      return;
    }

    if (currentUrl.trim().toLowerCase() === 'about:blank') {
      setWebFrameError(null);
      return;
    }

    try {
      const loadedUrl = frame.contentWindow?.location.href;
      if (loadedUrl === 'about:blank') {
        setWebFrameError('Site bloqueia abertura em iframe (CSP/X-Frame-Options)');
        return;
      }
    } catch {
      // Cross-origin carregou; acesso ao documento eh bloqueado por seguranca.
    }

    setWebFrameError(null);
  }, [currentUrl]);

  useEffect(() => {
    if (browserState.isDocked) {
      fillNavSpace();
    }
  }, [browserState.isDocked, fillNavSpace]);

  useEffect(() => {
    if (!tauriRuntime) {
      return;
    }

    const host = viewportHostRef.current;
    if (!host) {
      return;
    }

    const handleRefresh = () => {
      void syncNativeBounds();
    };

    const observer = new ResizeObserver(handleRefresh);
    observer.observe(host);
    window.addEventListener('resize', handleRefresh);
    window.addEventListener('scroll', handleRefresh, true);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleRefresh);
      window.removeEventListener('scroll', handleRefresh, true);
    };
  }, [syncNativeBounds, tauriRuntime]);

  useEffect(() => () => {
    webviewSessionRef.current += 1;
    nativeWebviewReadyRef.current = false;
    const webview = nativeWebviewRef.current;
    nativeWebviewRef.current = null;
    if (webview) {
      void webview.close().catch(() => undefined);
    }
  }, []);

  return (
    <div className={styles.browserModule}>
      <div className={`${styles.toolbar} ${browserState.isDocked ? `${styles.docked} ${styles[browserState.dockPosition || 'top']}` : styles.undocked}`}>
        {browserState.isDocked ? (
          <>
            <button type="button" className={styles.navButton} onClick={goHome} title="Home">
              🏠
            </button>
            <button type="button" className={styles.navButton} onClick={goBack} disabled={!canGoBack} title="Voltar">
              ◀
            </button>
            <button type="button" className={styles.navButton} onClick={goForward} disabled={!canGoForward} title="Avançar">
              ▶
            </button>
            <input
              className={styles.urlInput}
              value={urlInputValue}
              onChange={(event) => setUrlInputValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  navigateTo(urlInputValue);
                }
              }}
              placeholder="Digite a URL"
              aria-label="URL"
            />
            <button
              type="button"
              className={styles.toolButton}
              onClick={() => togglePanel('downloads')}
              aria-pressed={browserState.panel === 'downloads'}
              title="Downloads"
            >
              📥
            </button>
            <button
              type="button"
              className={styles.toolButton}
              onClick={() => togglePanel('config')}
              aria-pressed={browserState.panel === 'config'}
              title="Configurações"
            >
              ⚙️
            </button>
            {!tauriRuntime ? (
              <button
                type="button"
                className={styles.toolButton}
                onClick={openInNewTab}
                title="Abrir em nova aba"
              >
                Abrir
              </button>
            ) : null}
            <button
              type="button"
              className={styles.dockButton}
              onClick={toggleDock}
              title="Undock"
            >
              ⬚
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={styles.dockButton}
              onClick={toggleDock}
              title="Dock"
            >
              ⬚
            </button>
            {!browserState.isDocked && browserState.undockPosition && (
              <>
                <button
                  type="button"
                  className={styles.dockButton}
                  onClick={() => moveUndocked('up')}
                  title="Mover para cima"
                >
                  ▲
                </button>
                <button
                  type="button"
                  className={styles.dockButton}
                  onClick={() => moveUndocked('down')}
                  title="Mover para baixo"
                >
                  ▼
                </button>
                <button
                  type="button"
                  className={styles.dockButton}
                  onClick={() => moveUndocked('left')}
                  title="Mover para esquerda"
                >
                  ◄
                </button>
                <button
                  type="button"
                  className={styles.dockButton}
                  onClick={() => moveUndocked('right')}
                  title="Mover para direita"
                >
                  ►
                </button>
              </>
            )}
          </>
        )}
      </div>

      <div className={`${styles.content} ${!browserState.isDocked ? styles.undockedContent : styles[`docked${browserState.dockPosition ? browserState.dockPosition.charAt(0).toUpperCase() + browserState.dockPosition.slice(1) : 'Top'}`]}`}>
        <div className={styles.viewportStack}>
          {tauriRuntime ? (
            <>
              <div ref={viewportHostRef} className={styles.viewportHost} />
              {nativeError ? (
                <div className={styles.fallbackMessage}>
                  {`Falha ao abrir browser nativo: ${nativeError}`}
                </div>
              ) : null}
            </>
          ) : (
            <>
              {!iframeBlockedByPolicy ? (
                <iframe
                  ref={webFrameRef}
                  className={styles.webFrame}
                  src={currentUrl}
                  title={`Browser web ${instance.id}`}
                  onLoad={() => {
                    window.requestAnimationFrame(() => inspectWebFrameLoad());
                  }}
                  onError={() => setWebFrameError('Falha ao carregar no navegador')}
                />
              ) : null}
              {webFrameError ? (
                <div className={styles.fallbackMessage}>
                  <div className={styles.fallbackCard}>
                    <p className={styles.fallbackText}>
                      {`${webFrameError}. Alguns sites exigem abertura em nova aba.`}
                    </p>
                    <button type="button" className={styles.fallbackButton} onClick={openInNewTab}>
                      Abrir em nova aba
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}

          <div className={styles.nativeBadge}>{currentUrl}</div>
        </div>

        {browserState.panel === 'downloads' ? (
          <aside className={styles.sidePanel}>
            <h4 className={styles.sidePanelTitle}>Downloads</h4>
            <p className={styles.sidePanelText}>Sem downloads ativos.</p>
          </aside>
        ) : null}

        {browserState.panel === 'config' ? (
          <aside className={styles.sidePanel}>
            <h4 className={styles.sidePanelTitle}>Configuracao</h4>
            <label className={styles.sidePanelLabel} htmlFor={`browser-home-${instance.id}`}>
              Home URL
            </label>
            <input
              id={`browser-home-${instance.id}`}
              className={styles.sidePanelInput}
              value={homeInputValue}
              onChange={(event) => setHomeInputValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  saveHomeUrl();
                }
              }}
              placeholder="https://..."
            />
            <div className={styles.sidePanelActions}>
              <button type="button" className={styles.sidePanelButton} onClick={saveHomeUrl}>
                Salvar Home
              </button>
              <button type="button" className={styles.sidePanelButton} onClick={useCurrentAsHome}>
                Usar atual
              </button>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
