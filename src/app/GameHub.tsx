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
import { loadPersistedWorkspace, persistWorkspace } from './persistence/storage';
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
import styles from './GameHub.module.css';

interface ContextMenuState {
  x: number;
  y: number;
  targetId?: string;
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

export default function GameHub() {
  const tauriRuntime = isTauriRuntime();
  const viewport = useViewportSize();
  const dockRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<WorkspaceState | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      const persisted = await loadPersistedWorkspace();
      const hydratedState = hydrateWorkspaceState(persisted) ?? createDefaultWorkspace();
      if (!cancelled) {
        setWorkspace(hydratedState);
        setHydrated(true);
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !workspace) {
      return;
    }

    void persistWorkspace(workspace);
  }, [workspace, hydrated]);

  const mutateWorkspace = useCallback((updater: (state: WorkspaceState) => WorkspaceState) => {
    setWorkspace((current) => {
      if (!current) {
        return current;
      }
      return updater(current);
    });
  }, []);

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
            decorations: false,
            transparent: true,
            shadow: false,
            alwaysOnTop: true,
            skipTaskbar: true,
            focus: true,
            maximizable: false,
            minimizable: false,
            closable: false,
            parent: 'main',
          });
        } else {
          await existing.setTitle(instance.title);
          await existing.setSizeConstraints({
            minWidth: definition.widgetMinWidth,
            minHeight: definition.widgetMinHeight,
            maxWidth: definition.widgetMaxWidth,
            maxHeight: maxHeightConstraint,
          });

          const currentSize = await existing.outerSize();
          if (currentSize.width !== width || currentSize.height !== height) {
            await existing.setSize(new LogicalSize(width, height));
          }
        }
      }

      const allWindows = await getAllWebviewWindows();
      for (const candidate of allWindows) {
        if (candidate.label.startsWith('widget:') && !expectedLabels.has(candidate.label)) {
          await candidate.close().catch(() => undefined);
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

  const updateDockLayout = useCallback(
    (nextLayout: LayoutNode) => {
      mutateWorkspace((state) => ({
        ...state,
        dockLayout: nextLayout,
      }));
    },
    [mutateWorkspace],
  );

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

    const moduleItems = MODULE_TYPES.filter((type) => type !== 'nav').map((type) => ({
      id: `add-${type}`,
      label: getModuleTypeDefinition(type).title,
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
    ];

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

    return items;
  }, [workspace, createModule, activeTarget, removeInstance, toggleMode]);

  if (!workspace) {
    return <div className={styles.loading}>Carregando workspace...</div>;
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
