import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { LogicalSize } from '@tauri-apps/api/window';
import { getAllWebviewWindows, WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ContextMenu, { type ContextMenuItem } from './components/ContextMenu';
import DockLayout from './components/DockLayout';
import {
  createDefaultWorkspace,
  createModuleInstance,
  dockModuleIntoNav,
  getOpenDockInstances,
  getOpenWidgetInstances,
  hydrateWorkspaceState,
  removeModuleInstance,
  resolveWidgetBoundsForType,
  restoreModuleFromNav,
  setModuleMode,
  type WorkspaceState,
  updateModuleConfig,
  updateWidgetBounds,
} from './domain/workspace';
import type { LayoutNode } from './domain/layoutTree';
import { getModuleTypeDefinition, MODULE_TYPES, type ModuleType } from './domain/moduleTypes';
import { clearPersistedWorkspace, loadPersistedWorkspace, persistWorkspace } from './persistence/storage';
import {
  WIDGET_ACTION_EVENT,
  WIDGET_BOUNDS_EVENT,
  WIDGET_READY_EVENT,
  WIDGET_STATE_EVENT,
  type WidgetActionPayload,
  type WidgetBoundsPayload,
  type WidgetReadyPayload,
  type WidgetStatePayload,
} from './widgetEvents';
import { getWidgetUrl, getWidgetWindowLabel, isTauriRuntime } from './widgetRuntime';
import { listenSearchAllCommand, type SearchAllProfileSummary } from './searchAllEvents';
import styles from './GameHub.module.css';

interface ContextMenuState {
  x: number;
  y: number;
  targetId?: string;
}

function readCompactControlIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const controlIds: string[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }

    const entry = item as Record<string, unknown>;
    if (entry.moduleType !== 'controls' || typeof entry.instanceId !== 'string') {
      continue;
    }

    controlIds.push(entry.instanceId);
  }

  return controlIds;
}

function useViewportSize() {
  const [size, setSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  useEffect(() => {
    const handleResize = () => {
      setSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return size;
}

interface GameHubProps {
  userId: string;
  onEditProfile: () => void;
  onSignOut: () => Promise<void> | void;
}

export default function GameHub({ userId, onEditProfile, onSignOut }: GameHubProps) {
  const tauriRuntime = isTauriRuntime();
  const viewport = useViewportSize();
  const dockRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<WorkspaceState | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const mutateWorkspace = useCallback((updater: (state: WorkspaceState) => WorkspaceState) => {
    setWorkspace((current) => {
      if (!current) {
        return current;
      }
      return updater(current);
    });
  }, []);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    let cancelled = false;
    setHydrated(false);
    setWorkspace(null);

    const hydrate = async () => {
      try {
        const persisted = await loadPersistedWorkspace(userId);
        const hydratedState = hydrateWorkspaceState(persisted) ?? createDefaultWorkspace();
        if (!cancelled) {
          setWorkspace(hydratedState);
        }
      } catch (error) {
        console.error('[GameHub] Falha ao hidratar workspace. Usando estado padrao.', error);
        if (!cancelled) {
          setWorkspace(createDefaultWorkspace());
        }
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!hydrated || !workspace) {
      return;
    }

    void persistWorkspace(userId, workspace);
  }, [workspace, hydrated, userId]);

  useEffect(() => {
    if (!tauriRuntime) {
      return;
    }

    let unlistenReady: UnlistenFn | undefined;
    let unlistenAction: UnlistenFn | undefined;
    let unlistenBounds: UnlistenFn | undefined;

    const setup = async () => {
      unlistenReady = await listen<WidgetReadyPayload>(WIDGET_READY_EVENT, ({ payload }) => {
        const current = workspaceRef.current;
        if (!current) {
          return;
        }

        const instance =
          current.instances.find(
            (entry) =>
              entry.id === payload.instanceId &&
              entry.mode === 'widget' &&
              !entry.isClosed,
          ) ?? null;

        const response: WidgetStatePayload = {
          instanceId: payload.instanceId,
          instance,
        };

        void emitTo(payload.windowLabel, WIDGET_STATE_EVENT, response);
      });

      unlistenAction = await listen<WidgetActionPayload>(WIDGET_ACTION_EVENT, ({ payload }) => {
        mutateWorkspace((state) => {
          const target = state.instances.find((entry) => entry.id === payload.instanceId);
          if (!target) {
            return state;
          }

          if (payload.action === 'to-dock') {
            return setModuleMode(state, payload.instanceId, 'dock');
          }

          if (payload.action === 'remove') {
            return removeModuleInstance(state, payload.instanceId);
          }

          if (payload.action === 'config') {
            return updateModuleConfig(state, payload.instanceId, payload.patch);
          }

          return state;
        });
      });

      unlistenBounds = await listen<WidgetBoundsPayload>(WIDGET_BOUNDS_EVENT, ({ payload }) => {
        mutateWorkspace((state) => {
          const target = state.instances.find((entry) => entry.id === payload.instanceId);
          if (!target || target.mode !== 'widget' || target.isClosed) {
            return state;
          }

          return updateWidgetBounds(state, payload.instanceId, payload.bounds);
        });
      });
    };

    void setup();

    return () => {
      unlistenReady?.();
      unlistenAction?.();
      unlistenBounds?.();
    };
  }, [mutateWorkspace, tauriRuntime]);

  useEffect(() => {
    if (!tauriRuntime || !hydrated || !workspace) {
      return;
    }

    let cancelled = false;

    const syncWidgetWindows = async () => {
      const widgetInstances = getOpenWidgetInstances(workspace);
      const expectedLabels = new Set(widgetInstances.map((entry) => getWidgetWindowLabel(entry.id)));

      for (const instance of widgetInstances) {
        if (cancelled) {
          return;
        }

        const label = getWidgetWindowLabel(instance.id);
        const definition = getModuleTypeDefinition(instance.type);
        const width = definition.widgetMaxWidth === undefined
          ? Math.max(definition.widgetMinWidth, instance.widgetBounds.width)
          : Math.min(definition.widgetMaxWidth, Math.max(definition.widgetMinWidth, instance.widgetBounds.width));
        const height = definition.widgetMaxHeight === undefined
          ? Math.max(definition.widgetMinHeight, instance.widgetBounds.height)
          : Math.min(definition.widgetMaxHeight, Math.max(definition.widgetMinHeight, instance.widgetBounds.height));
        const maxHeightConstraint =
          definition.widgetMaxHeight ?? (definition.widgetMaxWidth === undefined ? undefined : 10_000);
        const existing = await WebviewWindow.getByLabel(label);

        if (!existing) {
          console.log('[GameHub] Criando novo widget:', instance.type, 'alwaysOnTop:', definition.alwaysOnTop !== false, 'minimizable:', definition.type === 'chat' ? false : true);

          new WebviewWindow(label, {
            title: instance.title,
            url: getWidgetUrl(instance.id),
            x: instance.widgetBounds.x,
            y: instance.widgetBounds.y,
            width,
            height,
            minWidth: definition.widgetMinWidth,
            minHeight: definition.widgetMinHeight,
            maxWidth: definition.widgetMaxWidth,
            maxHeight: maxHeightConstraint,
            center: false,
            resizable: true,
            decorations: definition.type === 'chat' ? false : true,
            transparent: true,
            shadow: false,
            alwaysOnTop: definition.alwaysOnTop !== false,
            skipTaskbar: true,
            focus: true,
            maximizable: false,
            minimizable: definition.type === 'chat' ? false : true,
            closable: false,
            parent: definition.type === 'chat' ? undefined : 'main',
          });
        } else {
          await existing.setTitle(instance.title);

          // Removido setSizeConstraints por erro de permissão
          // await existing.setSizeConstraints({
          //   minWidth: definition.widgetMinWidth,
          //   minHeight: definition.widgetMinHeight,
          //   maxWidth: definition.widgetMaxWidth,
          //   maxHeight: maxHeightConstraint,
          // });

          const currentSize = await existing.outerSize();
          if (currentSize.width !== width || currentSize.height !== height) {
            await existing.setSize(new LogicalSize(width, height));
          }

          // Forçar atualização do alwaysOnTop se necessário
          if (definition.alwaysOnTop !== false) {
            await existing.setAlwaysOnTop(true).catch(() => undefined);
          }
        }
      }

      const allWindows = await getAllWebviewWindows();
      for (const candidate of allWindows) {
        if (candidate.label.startsWith('widget:') && !expectedLabels.has(candidate.label)) {
          // Verificação adicional: só fechar se a janela realmente não existir mais no workspace
          const widgetId = candidate.label.replace('widget:', '');
          const stillExists = workspace.instances.some(instance =>
            instance.id === widgetId && instance.mode === 'widget' && !instance.isClosed
          );

          if (!stillExists) {
            await candidate.close().catch(() => undefined);
          }
        }
      }
    };

    void syncWidgetWindows();

    return () => {
      cancelled = true;
    };
  }, [hydrated, tauriRuntime, workspace]);

  useEffect(() => {
    if (!tauriRuntime || !workspace) {
      return;
    }

    const widgetInstances = getOpenWidgetInstances(workspace);
    widgetInstances.forEach((instance) => {
      const payload: WidgetStatePayload = {
        instanceId: instance.id,
        instance,
      };

      void emitTo(getWidgetWindowLabel(instance.id), WIDGET_STATE_EVENT, payload).catch(() => undefined);
    });
  }, [tauriRuntime, workspace]);

  const openContextMenu = useCallback((event: MouseEvent, instanceId?: string) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      targetId: instanceId,
    });
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const createModule = useCallback(
    (type: ModuleType, options?: { mode?: 'dock' | 'widget' }) => {
      mutateWorkspace((state) => {
        return createModuleInstance(state, type, {
          mode: options?.mode,
        });
      });
    },
    [mutateWorkspace],
  );

  const openFeedProfileFromSearch = useCallback((profile: SearchAllProfileSummary) => {
    mutateWorkspace((state) => {
      const profileConfigPatch: Record<string, unknown> = {
        feedActiveTab: 'profile',
        profileId: profile.id,
        profileUsername: profile.username,
        profileDisplayName: profile.displayName,
        profileAvatarUrl: profile.avatarUrl,
      };

      const openDockFeed = state.instances.find((instance) => (
        instance.type === 'feed'
        && instance.mode === 'dock'
        && !instance.isClosed
      ));

      if (openDockFeed) {
        return updateModuleConfig(state, openDockFeed.id, profileConfigPatch);
      }

      const openFeed = state.instances.find((instance) => (
        instance.type === 'feed'
        && !instance.isClosed
      ));

      if (openFeed) {
        const dockedState = openFeed.mode === 'dock'
          ? state
          : setModuleMode(state, openFeed.id, 'dock');

        return updateModuleConfig(dockedState, openFeed.id, profileConfigPatch);
      }

      return createModuleInstance(state, 'feed', {
        mode: 'dock',
        config: profileConfigPatch,
      });
    });
  }, [mutateWorkspace]);

  useEffect(() => {
    const unlisten = listenSearchAllCommand((command) => {
      if (command.type === 'add-module') {
        createModule(command.moduleType, {
          mode: command.mode,
        });
        return;
      }

      if (command.type === 'open-feed-profile') {
        openFeedProfileFromSearch(command.profile);
      }
    });

    return unlisten;
  }, [createModule, openFeedProfileFromSearch]);

  const removeInstance = useCallback(
    (instanceId: string) => {
      mutateWorkspace((state) => removeModuleInstance(state, instanceId));
    },
    [mutateWorkspace],
  );

  const dockInstanceIntoNav = useCallback(
    (activeInstanceId: string, navInstanceId: string) => {
      mutateWorkspace((state) => dockModuleIntoNav(state, activeInstanceId, navInstanceId));
    },
    [mutateWorkspace],
  );

  const restoreDockInstanceFromNav = useCallback(
    (navInstanceId: string, compactInstanceId: string, targetDockIndex?: number) => {
      mutateWorkspace((state) => restoreModuleFromNav(state, navInstanceId, compactInstanceId, targetDockIndex));
    },
    [mutateWorkspace],
  );

  const convertDockToWidget = useCallback(
    (instanceId: string, point: { x: number; y: number }) => {
      mutateWorkspace((state) => {
        const instance = state.instances.find((entry) => entry.id === instanceId);
        if (!instance) {
          return state;
        }

        const bounds = resolveWidgetBoundsForType(instance, viewport.width, viewport.height, point);
        return setModuleMode(state, instanceId, 'widget', { widgetBounds: bounds });
      });
    },
    [mutateWorkspace, viewport.height, viewport.width],
  );

  const toggleMode = useCallback(
    (instanceId: string) => {
      mutateWorkspace((state) => {
        const instance = state.instances.find((entry) => entry.id === instanceId);
        if (!instance) {
          return state;
        }

        if (instance.mode === 'dock') {
          const bounds = resolveWidgetBoundsForType(instance, viewport.width, viewport.height);
          return setModuleMode(state, instanceId, 'widget', { widgetBounds: bounds });
        }

        return setModuleMode(state, instanceId, 'dock');
      });
    },
    [mutateWorkspace, viewport.height, viewport.width],
  );

  const patchInstanceConfig = useCallback(
    (instanceId: string, patch: Record<string, unknown>) => {
      mutateWorkspace((state) => updateModuleConfig(state, instanceId, patch));
    },
    [mutateWorkspace],
  );

  const createControlsInsideNav = useCallback(
    (navInstanceId: string) => {
      mutateWorkspace((state) => {
        let nextState = createModuleInstance(state, 'controls', { mode: 'dock' });
        const createdControlsId = `controls-${nextState.counters.controls}`;
        nextState = dockModuleIntoNav(nextState, createdControlsId, navInstanceId);
        return nextState;
      });
    },
    [mutateWorkspace],
  );

  const removeControlsFromNav = useCallback(
    (navInstanceId: string) => {
      mutateWorkspace((state) => {
        const navInstance = state.instances.find((instance) => instance.id === navInstanceId);
        if (!navInstance || navInstance.type !== 'nav') {
          return state;
        }

        const compactControlIds = readCompactControlIds(navInstance.config.compactModules);
        if (compactControlIds.length === 0) {
          return state;
        }

        let nextState = state;
        compactControlIds.forEach((instanceId) => {
          nextState = removeModuleInstance(nextState, instanceId);
        });
        return nextState;
      });
    },
    [mutateWorkspace],
  );

  const updateDockLayout = useCallback(
    (nextLayout: LayoutNode) => {
      mutateWorkspace((state) => ({
        ...state,
        dockLayout: nextLayout,
      }));
    },
    [mutateWorkspace],
  );

  const resetWorkspaceLayout = useCallback(() => {
    const nextWorkspace = createDefaultWorkspace();
    setWorkspace(nextWorkspace);
    workspaceRef.current = nextWorkspace;
    setHydrated(true);

    void (async () => {
      await clearPersistedWorkspace(userId);
      await persistWorkspace(userId, nextWorkspace);
    })();
  }, [userId]);

  const activeTarget = useMemo(() => {
    if (!workspace || !contextMenu?.targetId) {
      return null;
    }
    return workspace.instances.find((instance) => instance.id === contextMenu.targetId) ?? null;
  }, [workspace, contextMenu]);

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!workspace) {
      return [];
    }

    const moduleItems = MODULE_TYPES
      .filter((type) => type !== 'nav' && type !== 'controls')
      .map((type) => ({
        id: `add-${type}`,
        label: type === 'browser' && !tauriRuntime
          ? `${getModuleTypeDefinition(type).title} (somente app desktop)`
          : getModuleTypeDefinition(type).title,
        disabled: type === 'browser' && !tauriRuntime,
        onSelect: () => createModule(type, { mode: 'dock' }),
      }));

    const navSubmenu: ContextMenuItem[] = [
      {
        id: 'add-nav-dock',
        label: 'Criar Nav (Dock)',
        onSelect: () => createModule('nav', { mode: 'dock' }),
      },
      {
        id: 'add-nav-widget',
        label: 'Criar Nav (Widget)',
        onSelect: () => createModule('nav', { mode: 'widget' }),
      },
    ];

    const items: ContextMenuItem[] = [
      {
        id: 'menu-add-module',
        label: 'Adicionar modulo',
        submenu: [
          ...moduleItems,
          {
            id: 'menu-add-nav',
            label: 'Nav',
            submenu: navSubmenu,
          },
        ],
      },
      {
        id: 'account-edit-profile',
        label: 'Editar perfil',
        onSelect: onEditProfile,
      },
      {
        id: 'account-sign-out',
        label: 'Sair',
        danger: true,
        onSelect: () => {
          void onSignOut();
        },
      },
    ];

    if (activeTarget?.type === 'nav' && activeTarget.mode === 'dock' && !activeTarget.isClosed) {
      const compactControlIds = readCompactControlIds(activeTarget.config.compactModules);

      items.unshift({
        id: `nav-remove-controls-${activeTarget.id}`,
        label: 'Nav: remover App Controls',
        danger: true,
        disabled: compactControlIds.length === 0,
        onSelect: () => removeControlsFromNav(activeTarget.id),
      });

      items.unshift({
        id: `nav-controls-${activeTarget.id}`,
        label: 'Nav: criar App Controls',
        onSelect: () => createControlsInsideNav(activeTarget.id),
      });
    }

    if (activeTarget) {
      items.push({
        id: `toggle-mode-${activeTarget.id}`,
        label: activeTarget.mode === 'dock' ? `Mover ${activeTarget.title} para Widget` : `Mover ${activeTarget.title} para Dock`,
        onSelect: () => toggleMode(activeTarget.id),
      });

      items.push({
        id: `remove-${activeTarget.id}`,
        label: `Remover ${activeTarget.title}`,
        danger: true,
        onSelect: () => removeInstance(activeTarget.id),
      });
    }

    items.push({
      id: 'reset-layout',
      label: 'Resetar layout',
      danger: true,
      onSelect: () => resetWorkspaceLayout(),
    });

    return items;
  }, [
    workspace,
    createModule,
    activeTarget,
    removeInstance,
    toggleMode,
    createControlsInsideNav,
    removeControlsFromNav,
    resetWorkspaceLayout,
    onEditProfile,
    onSignOut,
    tauriRuntime,
  ]);

  if (!workspace) {
    return <div>Carregando workspace...</div>;
  }

  const dockInstances = getOpenDockInstances(workspace);

  return (
    <main className={styles.root} onContextMenu={(event) => openContextMenu(event)}>
      <div className={styles.ambientGlow} aria-hidden />

      <div className={styles.shell}>
        <DockLayout
          instances={dockInstances}
          layoutTree={workspace.dockLayout}
          dockRef={dockRef}
          onDockLayoutChange={updateDockLayout}
          onDockInstanceIntoNav={dockInstanceIntoNav}
          onRestoreModuleFromNav={restoreDockInstanceFromNav}
          onConvertDockToWidget={convertDockToWidget}
          onContextMenu={openContextMenu}
          onConfigChange={patchInstanceConfig}
        />
      </div>

      <ContextMenu
        position={
          contextMenu
            ? {
              x: contextMenu.x,
              y: contextMenu.y,
            }
            : null
        }
        items={contextMenuItems}
        onClose={closeContextMenu}
      />
    </main>
  );
}
