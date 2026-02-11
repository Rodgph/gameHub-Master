import type { UnlistenFn } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { open } from '@tauri-apps/plugin-dialog';
import { exists, readDir, readTextFile } from '@tauri-apps/plugin-fs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTauriRuntime } from '../../app/widgetRuntime';
import type { ModuleComponentProps } from '../types';
import styles from './FavoriteModule.module.css';

type GamePlatform = 'steam' | 'epic' | 'manual';

interface FavoriteItem {
  id: string;
  name: string;
  exePath: string;
  coverPath?: string;
  iconPath?: string;
  platform?: GamePlatform;
}

interface GameVisuals {
  coverPath?: string;
  iconPath?: string;
}

type DropSource = 'native' | 'browser' | 'picker';
type RegisterResult = 'added' | 'duplicate' | 'invalid-path' | 'not-found' | 'unsupported-extension';

interface LegacyFavoriteApp {
  id?: unknown;
  name?: unknown;
  path?: unknown;
  type?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getFileExtension(filePath: string): string {
  const fileName = filePath.split(/[/\\]/).pop() ?? '';
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : '';
}

function getFileNameWithoutExtension(filePath: string): string {
  const fileName = filePath.split(/[/\\]/).pop() ?? 'Unknown game';
  const dotIndex = fileName.lastIndexOf('.');
  const baseName = dotIndex >= 0 ? fileName.slice(0, dotIndex) : fileName;
  return baseName.trim() || 'Unknown game';
}

function normalizePath(rawPath: string): string {
  let normalized = rawPath.trim();

  if (normalized.toLowerCase().startsWith('file://')) {
    normalized = normalized.replace(/^file:\/\//i, '');
    if (/^\/[a-zA-Z]:/.test(normalized)) {
      normalized = normalized.slice(1);
    }

    try {
      normalized = decodeURIComponent(normalized);
    } catch {
      // Keep the original string when URI decoding fails.
    }
  }

  return normalized.replace(/\//g, '\\');
}

function isAbsoluteWindowsPath(filePath: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(filePath) || /^\\\\[^\\]+\\[^\\]+/.test(filePath);
}

function detectPlatform(filePath: string): GamePlatform {
  const lowerPath = filePath.toLowerCase();
  const extension = getFileExtension(lowerPath);

  if (extension === '.lnk') {
    return 'manual';
  }

  if (lowerPath.includes('\\steamapps\\') || lowerPath.includes('\\steam\\')) {
    return 'steam';
  }

  if (lowerPath.includes('\\epic games\\') || lowerPath.includes('\\epicgameslauncher\\')) {
    return 'epic';
  }

  return 'manual';
}

function isSupportedLaunchFile(filePath: string): boolean {
  const extension = getFileExtension(filePath);
  return extension === '.exe' || extension === '.lnk' || extension === '.url' || extension === '.bat';
}

function joinWindowsPath(parent: string, child: string): string {
  if (!parent) {
    return child;
  }

  if (parent.endsWith('\\') || parent.endsWith('/')) {
    return `${parent}${child}`;
  }

  return `${parent}\\${child}`;
}

function getSteamInstallDirName(filePath: string): string | null {
  const normalized = normalizePath(filePath);
  const marker = '\\steamapps\\common\\';
  const lowerPath = normalized.toLowerCase();
  const markerIndex = lowerPath.indexOf(marker);

  if (markerIndex < 0) {
    return null;
  }

  const tail = normalized.slice(markerIndex + marker.length);
  const installDir = tail.split(/[/\\]/)[0];
  return installDir?.trim() ? installDir.trim() : null;
}

function getSteamAppsDirectory(filePath: string): string | null {
  const normalized = normalizePath(filePath);
  const marker = '\\steamapps\\';
  const lowerPath = normalized.toLowerCase();
  const markerIndex = lowerPath.indexOf(marker);

  if (markerIndex < 0) {
    return null;
  }

  return normalized.slice(0, markerIndex + '\\steamapps'.length);
}

function parseManifestValue(content: string, key: 'appid' | 'installdir'): string | null {
  const match = content.match(new RegExp(`"${key}"\\s+"([^"]+)"`, 'i'));
  const value = match?.[1]?.trim();
  return value && value.length > 0 ? value : null;
}

async function findSteamAppId(filePath: string): Promise<string | null> {
  const installDirName = getSteamInstallDirName(filePath);
  const steamAppsDirectory = getSteamAppsDirectory(filePath);

  if (!installDirName || !steamAppsDirectory) {
    return null;
  }

  let entries: Awaited<ReturnType<typeof readDir>>;
  try {
    entries = await readDir(steamAppsDirectory);
  } catch {
    return null;
  }

  const expectedInstallDir = installDirName.toLowerCase();
  const manifestCandidates = entries.filter((entry) => {
    const lowerName = entry.name.toLowerCase();
    return entry.isFile && lowerName.startsWith('appmanifest_') && lowerName.endsWith('.acf');
  });

  for (const entry of manifestCandidates) {
    try {
      const manifestPath = joinWindowsPath(steamAppsDirectory, entry.name);
      const manifestContents = await readTextFile(manifestPath);
      const manifestInstallDir = parseManifestValue(manifestContents, 'installdir');
      if (!manifestInstallDir || manifestInstallDir.toLowerCase() !== expectedInstallDir) {
        continue;
      }

      const appId = parseManifestValue(manifestContents, 'appid');
      if (appId) {
        return appId;
      }
    } catch {
      // Try the next manifest candidate.
    }
  }

  return null;
}

function buildSteamCoverUrl(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`;
}

function buildFavoriteItem(filePath: string): FavoriteItem {
  return {
    id: createId(),
    name: getFileNameWithoutExtension(filePath),
    exePath: filePath,
    platform: detectPlatform(filePath),
  };
}

function readLegacyGame(value: unknown): FavoriteItem | null {
  if (!isRecord(value)) {
    return null;
  }

  const legacy = value as LegacyFavoriteApp;
  if (typeof legacy.path !== 'string') {
    return null;
  }

  const normalizedPath = normalizePath(legacy.path);
  if (!isAbsoluteWindowsPath(normalizedPath)) {
    return null;
  }

  const platform: GamePlatform = legacy.type === 'steam' ? 'steam' : 'manual';

  return {
    id: typeof legacy.id === 'string' ? legacy.id : createId(),
    name: typeof legacy.name === 'string' && legacy.name.trim()
      ? legacy.name.trim()
      : getFileNameWithoutExtension(normalizedPath),
    exePath: normalizedPath,
    platform,
  };
}

function readCurrentGame(value: unknown): FavoriteItem | null {
  if (!isRecord(value)) {
    return null;
  }

  if (typeof value.exePath !== 'string') {
    return null;
  }

  const normalizedPath = normalizePath(value.exePath);
  if (!isAbsoluteWindowsPath(normalizedPath)) {
    return null;
  }

  const platform = value.platform;
  const safePlatform: GamePlatform | undefined =
    platform === 'steam' || platform === 'epic' || platform === 'manual'
      ? platform
      : undefined;

  return {
    id: typeof value.id === 'string' ? value.id : createId(),
    name: typeof value.name === 'string' && value.name.trim()
      ? value.name.trim()
      : getFileNameWithoutExtension(normalizedPath),
    exePath: normalizedPath,
    coverPath: typeof value.coverPath === 'string' ? value.coverPath : undefined,
    iconPath: typeof value.iconPath === 'string' ? value.iconPath : undefined,
    platform: safePlatform ?? detectPlatform(normalizedPath),
  };
}

function readGamesFromConfig(config: Record<string, unknown>): FavoriteItem[] {
  const current = Array.isArray(config.games) ? config.games : [];
  const legacy = Array.isArray(config.apps) ? config.apps : [];

  const parsedCurrent = current
    .map(readCurrentGame)
    .filter((entry): entry is FavoriteItem => entry !== null);

  const parsedLegacy = legacy
    .map(readLegacyGame)
    .filter((entry): entry is FavoriteItem => entry !== null);

  const merged = [...parsedCurrent, ...parsedLegacy];
  const byPath = new Map<string, FavoriteItem>();

  merged.forEach((entry) => {
    byPath.set(entry.exePath.toLowerCase(), entry);
  });

  return Array.from(byPath.values());
}

function stableStringify(items: FavoriteItem[]): string {
  return JSON.stringify(
    items.map(item => ({
      id: item.id,
      name: item.name,
      exePath: item.exePath,
      coverPath: item.coverPath,
      iconPath: item.iconPath,
      platform: item.platform,
    })).sort((a, b) => a.id.localeCompare(b.id))
  );
}

function extractNativeDropPaths(payload: unknown): string[] {
  if (Array.isArray(payload)) {
    return payload.filter((entry): entry is string => typeof entry === 'string');
  }

  if (!isRecord(payload)) {
    return [];
  }

  if (Array.isArray(payload.paths)) {
    return payload.paths.filter((entry): entry is string => typeof entry === 'string');
  }

  if (typeof payload.path === 'string') {
    return [payload.path];
  }

  return [];
}

function extractBrowserDropPaths(event: React.DragEvent): string[] {
  const fromFiles = Array.from(event.dataTransfer.files).map((file) => {
    const withPath = file as File & { path?: string; webkitRelativePath?: string };
    return withPath.path ?? withPath.webkitRelativePath ?? file.name;
  });

  if (fromFiles.length > 0) {
    return fromFiles;
  }

  const plainText = event.dataTransfer.getData('text/plain');
  return plainText ? [plainText] : [];
}

export function FavoriteModule({ instance, onConfigChange }: ModuleComponentProps) {
  const tauriRuntime = isTauriRuntime();
  const appWindow = useMemo(() => (tauriRuntime ? getCurrentWebviewWindow() : null), [tauriRuntime]);

  const [games, setGames] = useState<FavoriteItem[]>(() => readGamesFromConfig(instance.config));
  const [isNativeHover, setIsNativeHover] = useState(false);
  const [isBrowserHover, setIsBrowserHover] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draggedItem, setDraggedItem] = useState<FavoriteItem | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [launchingGameId, setLaunchingGameId] = useState<string | null>(null);

  const pickerRunningRef = useRef(false);
  const lastConfigHashRef = useRef<string>('');
  const gamesRef = useRef<FavoriteItem[]>(games);
  const lastNativeDropRef = useRef<{ signature: string; timestamp: number }>({
    signature: '',
    timestamp: 0,
  });
  const suppressLaunchUntilRef = useRef(0);
  const visualAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    gamesRef.current = games;
  }, [games]);

  // Anti-loop: só atualiza se a config realmente mudou
  useEffect(() => {
    const loadedGames = readGamesFromConfig(instance.config);
    const currentConfigHash = stableStringify(loadedGames);
    const currentStateHash = stableStringify(gamesRef.current);

    if (currentConfigHash !== lastConfigHashRef.current && currentConfigHash !== currentStateHash) {
      gamesRef.current = loadedGames;
      setGames(loadedGames);
    }
    lastConfigHashRef.current = currentConfigHash;
  }, [instance.config]);

  const saveGames = useCallback((newGames: FavoriteItem[]) => {
    gamesRef.current = newGames;
    setGames(newGames);
    lastConfigHashRef.current = stableStringify(newGames);
    onConfigChange({ games: newGames });
  }, [onConfigChange]);

  const resolveVisualsForPath = useCallback(async (
    filePath: string,
    platform: GamePlatform,
  ): Promise<GameVisuals> => {
    if (!tauriRuntime) {
      return {};
    }

    const normalizedPath = normalizePath(filePath);
    let iconPath: string | undefined;

    try {
      const highResIcon = await invoke<string>('app_extract_icon_data_url', {
        filePath: normalizedPath,
        size: 512,
      });
      if (typeof highResIcon === 'string' && highResIcon.length > 0) {
        iconPath = highResIcon;
      }
    } catch {
      // Keep fallback visuals when icon extraction fails.
    }

    if (platform === 'steam') {
      const appId = await findSteamAppId(normalizedPath);
      if (appId) {
        return {
          coverPath: buildSteamCoverUrl(appId),
          iconPath,
        };
      }
    }

    return {
      coverPath: iconPath,
      iconPath,
    };
  }, [tauriRuntime]);

  const updateGameVisuals = useCallback((gameId: string, visuals: GameVisuals) => {
    const currentGames = gamesRef.current;
    const targetIndex = currentGames.findIndex((game) => game.id === gameId);
    if (targetIndex < 0) {
      return;
    }

    const currentGame = currentGames[targetIndex];
    const nextCoverPath = currentGame.coverPath ?? visuals.coverPath;
    const nextIconPath = currentGame.iconPath ?? visuals.iconPath;

    if (nextCoverPath === currentGame.coverPath && nextIconPath === currentGame.iconPath) {
      return;
    }

    const nextGames = [...currentGames];
    nextGames[targetIndex] = {
      ...currentGame,
      coverPath: nextCoverPath,
      iconPath: nextIconPath,
    };
    saveGames(nextGames);
  }, [saveGames]);

  const registerPath = useCallback(async (rawPath: string, source: DropSource): Promise<RegisterResult> => {
    const normalizedPath = normalizePath(rawPath);

    if (!isAbsoluteWindowsPath(normalizedPath)) {
      setErrorMessage(
        source === 'picker'
          ? 'Caminho selecionado invalido.'
          : 'Drop sem caminho absoluto valido.',
      );
      return 'invalid-path';
    }

    if (!isSupportedLaunchFile(normalizedPath)) {
      setErrorMessage('Formato invalido. Use .exe, .lnk, .url ou .bat.');
      return 'unsupported-extension';
    }

    if (tauriRuntime) {
      try {
        const fileExists = await exists(normalizedPath);
        if (!fileExists) {
          setErrorMessage('Arquivo nao encontrado no caminho informado.');
          return 'not-found';
        }
      } catch {
        // Do not block registration when FS verification fails unexpectedly.
      }
    }

    const nextItem = buildFavoriteItem(normalizedPath);
    const currentGames = gamesRef.current;
    const alreadyExists = currentGames.some(
      (entry) => entry.exePath.toLowerCase() === nextItem.exePath.toLowerCase(),
    );

    if (alreadyExists) {
      setErrorMessage('Esse jogo ja foi registrado.');
      return 'duplicate';
    }

    const nextGames = [nextItem, ...currentGames];
    saveGames(nextGames);
    setErrorMessage(null);
    const visualKey = nextItem.exePath.toLowerCase();
    visualAttemptedRef.current.add(visualKey);
    void resolveVisualsForPath(nextItem.exePath, nextItem.platform ?? detectPlatform(nextItem.exePath))
      .then((visuals) => {
        updateGameVisuals(nextItem.id, visuals);
      })
      .catch(() => undefined);
    return 'added';
  }, [resolveVisualsForPath, saveGames, tauriRuntime, updateGameVisuals]);

  const openPickerFallback = useCallback(async (reason: string) => {
    if (!tauriRuntime || pickerRunningRef.current) {
      return;
    }

    pickerRunningRef.current = true;

    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: 'Selecionar executavel do jogo',
        filters: [
          {
            name: 'Executavel',
            extensions: ['exe'],
          },
        ],
      });

      const selectedPath = typeof selected === 'string'
        ? selected
        : Array.isArray(selected) && typeof selected[0] === 'string'
          ? selected[0]
          : null;

      if (!selectedPath) {
        setErrorMessage(`Drop falhou (${reason}) e nenhum .exe foi selecionado.`);
        return;
      }

      const result = await registerPath(selectedPath, 'picker');
      if (result === 'invalid-path' || result === 'not-found' || result === 'unsupported-extension') {
        setErrorMessage('Nao foi possivel registrar o .exe selecionado.');
      }
    } catch {
      setErrorMessage(`Falha ao abrir seletor manual (${reason}).`);
    } finally {
      pickerRunningRef.current = false;
    }
  }, [registerPath, tauriRuntime]);

  const processDropCandidates = useCallback(async (paths: string[], source: 'native' | 'browser') => {
    const firstCandidate = paths[0];

    if (!firstCandidate) {
      await openPickerFallback('sem paths');
      return;
    }

    const result = await registerPath(firstCandidate, source);
    if (result === 'invalid-path' || result === 'not-found' || result === 'unsupported-extension') {
      await openPickerFallback('path invalido');
    }
  }, [openPickerFallback, registerPath]);

  const processNativeDropCandidates = useCallback((paths: string[]) => {
    const normalizedPaths = paths.map(normalizePath);
    const signature = normalizedPaths.join('|').toLowerCase();
    const now = Date.now();
    const lastDrop = lastNativeDropRef.current;

    if (signature.length > 0 && signature === lastDrop.signature && now - lastDrop.timestamp < 300) {
      return;
    }

    lastNativeDropRef.current = {
      signature,
      timestamp: now,
    };

    void processDropCandidates(normalizedPaths, 'native');
  }, [processDropCandidates]);

  useEffect(() => {
    if (!tauriRuntime) {
      return;
    }

    const unresolvedGames = games.filter((game) => !game.coverPath || !game.iconPath);
    unresolvedGames.forEach((game) => {
      const key = game.exePath.toLowerCase();
      if (visualAttemptedRef.current.has(key)) {
        return;
      }

      visualAttemptedRef.current.add(key);
      void resolveVisualsForPath(game.exePath, game.platform ?? detectPlatform(game.exePath))
        .then((visuals) => {
          updateGameVisuals(game.id, visuals);
        })
        .catch(() => undefined);
    });
  }, [games, resolveVisualsForPath, tauriRuntime, updateGameVisuals]);

  useEffect(() => {
    if (!appWindow) {
      return;
    }

    let mounted = true;
    const unlistenList: UnlistenFn[] = [];

    const registerUnlisten = (unlisten: UnlistenFn) => {
      if (mounted) {
        unlistenList.push(unlisten);
      } else {
        unlisten();
      }
    };

    const setup = async () => {
      // Compatibilidade com listeners legados (Tauri v1 / payload manual).
      registerUnlisten(await appWindow.listen<unknown>('tauri://file-drop', ({ payload }) => {
        if (!mounted) {
          return;
        }

        setIsNativeHover(false);
        processNativeDropCandidates(extractNativeDropPaths(payload));
      }));

      registerUnlisten(await appWindow.listen<unknown>('tauri://file-drop-hover', () => {
        if (mounted) {
          setIsNativeHover(true);
        }
      }));

      registerUnlisten(await appWindow.listen<unknown>('tauri://file-drop-cancelled', () => {
        if (mounted) {
          setIsNativeHover(false);
        }
      }));

      // Tauri v2: tauri://drag-enter | tauri://drag-over | tauri://drag-drop | tauri://drag-leave.
      // Observacao Windows: Explorer -> app elevado (Admin) pode bloquear o drop por UIPI.
      registerUnlisten(await appWindow.onDragDropEvent((event) => {
        if (!mounted) {
          return;
        }

        if (event.payload.type === 'enter' || event.payload.type === 'over') {
          setIsNativeHover(true);
          return;
        }

        if (event.payload.type === 'leave') {
          setIsNativeHover(false);
          return;
        }

        setIsNativeHover(false);
        processNativeDropCandidates(event.payload.paths);
      }));
    };

    void setup();

    return () => {
      mounted = false;
      unlistenList.forEach((unlisten) => {
        unlisten();
      });
    };
  }, [appWindow, processNativeDropCandidates]);

  const removeGame = useCallback((gameId: string) => {
    const nextGames = games.filter((game) => game.id !== gameId);
    saveGames(nextGames);
  }, [games, saveGames]);

  const launchGame = useCallback(async (game: FavoriteItem) => {
    if (!tauriRuntime) {
      setErrorMessage('Abrir jogo requer app desktop (Tauri).');
      return;
    }

    setLaunchingGameId(game.id);
    setErrorMessage(null);

    try {
      await invoke('app_launch_target', {
        filePath: normalizePath(game.exePath),
      });
    } catch {
      setErrorMessage(`Nao foi possivel abrir ${game.name}.`);
    } finally {
      setLaunchingGameId((current) => (current === game.id ? null : current));
    }
  }, [tauriRuntime]);

  const handleGameCardClick = useCallback((game: FavoriteItem) => {
    if (Date.now() < suppressLaunchUntilRef.current) {
      return;
    }

    void launchGame(game);
  }, [launchGame]);

  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsBrowserHover(false);
    void processDropCandidates(extractBrowserDropPaths(event), 'browser');
  }, [processDropCandidates]);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
  }, []);

  const onDragEnter = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsBrowserHover(true);
  }, []);

  const onDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsBrowserHover(false);
  }, []);

  // Reorder handlers
  const handleDragStart = useCallback((game: FavoriteItem) => {
    setDraggedItem(game);
    suppressLaunchUntilRef.current = Date.now() + 500;
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverIndex(index);
  }, []);

  const handleDragLeave = useCallback(() => {
    setDragOverIndex(null);
  }, []);

  const handleDrop = useCallback((event: React.DragEvent, dropIndex: number) => {
    event.preventDefault();
    event.stopPropagation();

    if (!draggedItem) {
      setDragOverIndex(null);
      return;
    }

    const draggedIndex = games.findIndex(g => g.id === draggedItem.id);
    if (draggedIndex === -1 || draggedIndex === dropIndex) {
      setDragOverIndex(null);
      setDraggedItem(null);
      return;
    }

    const newGames = [...games];
    newGames.splice(draggedIndex, 1);
    newGames.splice(dropIndex, 0, draggedItem);

    saveGames(newGames);
    setDraggedItem(null);
    setDragOverIndex(null);
    suppressLaunchUntilRef.current = Date.now() + 500;
  }, [draggedItem, games, saveGames]);

  const handleDragEnd = useCallback(() => {
    setDraggedItem(null);
    setDragOverIndex(null);
    suppressLaunchUntilRef.current = Date.now() + 200;
  }, []);

  const isHovering = isNativeHover || isBrowserHover;

  return (
    <div className={styles.favoriteModule}>
      <h2 className={styles.title}>Favorite games and apps</h2>

      {games.length === 0 ? (
        <div className={styles.emptyState}>
          <div
            className={[
              styles.dropZone,
              isHovering ? styles.dropZoneHover : '',
              errorMessage ? styles.dropZoneError : '',
            ].join(' ')}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
          >
            <p className={styles.dropTitle}>Arraste o jogo aqui</p>
            <p className={styles.dropHint}>Aceita .exe, .lnk, .url, .bat</p>
            <button
              type="button"
              className={styles.pickerButton}
              onClick={() => {
                void openPickerFallback('acao manual');
              }}
            >
              Selecionar .exe manualmente
            </button>
            {errorMessage ? <p className={styles.errorText}>{errorMessage}</p> : null}
          </div>
          <p className={styles.emptyList}>Nenhum jogo favorito ainda.</p>
        </div>
      ) : (
        <div className={styles.carouselContainer}>
          <div className={styles.carouselRow}>
            {games.map((game, index) => (
              <div
                key={game.id}
                className={[
                  styles.gameCard,
                  draggedItem?.id === game.id ? styles.dragging : '',
                  dragOverIndex === index ? styles.dragOver : '',
                  launchingGameId === game.id ? styles.gameCardLaunching : '',
                ].join(' ')}
                draggable
                onClick={() => handleGameCardClick(game)}
                onDragStart={() => handleDragStart(game)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                title={`Abrir ${game.name}`}
              >
                <button
                  type="button"
                  className={styles.removeButton}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeGame(game.id);
                  }}
                  title="Remover"
                >
                  ×
                </button>

                <div className={styles.coverImage}>
                  {game.coverPath ? (
                    <img
                      src={game.coverPath}
                      alt={game.name}
                      className={styles.coverAsset}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        const image = event.currentTarget;
                        if (game.iconPath && image.src !== game.iconPath) {
                          image.src = game.iconPath;
                        }
                      }}
                    />
                  ) : (
                    <span>No Cover</span>
                  )}
                </div>

                <div className={styles.gameInfo}>
                  <h3 className={styles.gameName} title={game.name}>{game.name}</h3>
                  <p className={styles.gameMeta}>{game.platform ?? 'manual'}</p>
                </div>
              </div>
            ))}
          </div>

          <div
            className={[
              styles.dropZone,
              isHovering ? styles.dropZoneHover : '',
              errorMessage ? styles.dropZoneError : '',
            ].join(' ')}
            style={{ minHeight: '120px' }}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
          >
            <p className={styles.dropHint}>Arraste mais jogos aqui para adicionar</p>
            {errorMessage ? <p className={styles.errorText}>{errorMessage}</p> : null}
          </div>
        </div>
      )}
    </div>
  );
}
