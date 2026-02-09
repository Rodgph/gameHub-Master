import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow, WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ContextMenu, { type ContextMenuItem } from './components/ContextMenu';
import ModuleFrame from './components/ModuleFrame';
import ModuleRenderer from './components/ModuleRenderer';
import type { ModuleInstance } from './domain/workspace';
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
import { getWidgetInstanceIdFromSearch } from './widgetRuntime';
import styles from './WidgetShell.module.css';

interface ContextMenuState {
  x: number;
  y: number;
}

function isValidInstance(instanceId: string, instance: ModuleInstance | null): boolean {
  return Boolean(instance && instance.id === instanceId);
}

export default function WidgetShell() {
  const instanceId = getWidgetInstanceIdFromSearch(window.location.search);
  const currentWindow = useMemo(() => getCurrentWebviewWindow(), []);

  console.log('[WidgetShell] Iniciando com instanceId:', instanceId, 'URL:', window.location.search);

  const [instance, setInstance] = useState<ModuleInstance | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isPinned, setIsPinned] = useState(false); // Começa unpinned, será ajustado no useEffect
  const [magicCycleExecuted, setMagicCycleExecuted] = useState(false); // Controle do ciclo mágico

  const boundsTimer = useRef<number | null>(null);
  const ctrlDockTimer = useRef<number | null>(null);
  const ctrlPressedRef = useRef(false);
  const dockingRef = useRef(false);

  const togglePinned = useCallback(async () => {
    const newPinned = !isPinned;
    setIsPinned(newPinned);

    try {
      await currentWindow.setDecorations(!newPinned);
      console.log('[WidgetShell] Pinned:', newPinned, 'Decorations:', !newPinned);
    } catch (error) {
      console.error('[WidgetShell] Erro ao mudar decorations:', error);
    }
  }, [isPinned, currentWindow]);

  const openContextMenu = useCallback((event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    setContextMenu({
      x: event.clientX,
      y: event.clientY,
    });
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const emitBounds = useCallback(async () => {
    if (!instanceId) {
      return;
    }

    const [position, size] = await Promise.all([currentWindow.outerPosition(), currentWindow.outerSize()]);

    const payload: WidgetBoundsPayload = {
      instanceId,
      bounds: {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
      },
    };

    await emitTo('main', WIDGET_BOUNDS_EVENT, payload);
  }, [currentWindow, instanceId]);

  const isInsideMainWindow = useCallback(async () => {
    const mainWindow = await WebviewWindow.getByLabel('main');
    if (!mainWindow) {
      return false;
    }

    const [mainPosition, mainSize, widgetPosition, widgetSize] = await Promise.all([
      mainWindow.outerPosition(),
      mainWindow.outerSize(),
      currentWindow.outerPosition(),
      currentWindow.outerSize(),
    ]);

    const centerX = widgetPosition.x + widgetSize.width / 2;
    const centerY = widgetPosition.y + widgetSize.height / 2;

    return (
      centerX >= mainPosition.x &&
      centerX <= mainPosition.x + mainSize.width &&
      centerY >= mainPosition.y &&
      centerY <= mainPosition.y + mainSize.height
    );
  }, [currentWindow]);

  const tryDockByCtrlDrop = useCallback(async () => {
    if (!instanceId || !ctrlPressedRef.current || dockingRef.current) {
      return;
    }

    if (!(await isInsideMainWindow())) {
      return;
    }

    dockingRef.current = true;
    const payload: WidgetActionPayload = {
      instanceId,
      action: 'to-dock',
    };

    await emitTo('main', WIDGET_ACTION_EVENT, payload);
    await currentWindow.close();
  }, [currentWindow, instanceId, isInsideMainWindow]);

  useEffect(() => {
    if (!instanceId) {
      void currentWindow.close();
      return;
    }

    let mounted = true;
    let unlistenState: UnlistenFn | undefined;
    let unlistenMoved: UnlistenFn | undefined;
    let unlistenResized: UnlistenFn | undefined;

    const scheduleBoundsEmit = () => {
      if (boundsTimer.current !== null) {
        window.clearTimeout(boundsTimer.current);
      }

      boundsTimer.current = window.setTimeout(() => {
        void emitBounds();
      }, 90);
    };

    const scheduleCtrlDockCheck = () => {
      if (ctrlDockTimer.current !== null) {
        window.clearTimeout(ctrlDockTimer.current);
      }

      ctrlDockTimer.current = window.setTimeout(() => {
        void tryDockByCtrlDrop();
      }, 120);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Control') {
        ctrlPressedRef.current = true;
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Control') {
        ctrlPressedRef.current = false;
      }
    };

    const handleBlur = () => {
      ctrlPressedRef.current = false;
    };

    const setup = async () => {
      unlistenState = await listen<WidgetStatePayload>(WIDGET_STATE_EVENT, ({ payload }) => {
        if (payload.instanceId !== instanceId) {
          return;
        }

        if (!payload.instance) {
          void currentWindow.close();
          return;
        }

        setInstance(payload.instance);
      });

      unlistenMoved = await currentWindow.onMoved(() => {
        if (mounted) {
          scheduleBoundsEmit();
          scheduleCtrlDockCheck();
        }
      });

      unlistenResized = await currentWindow.onResized(() => {
        if (mounted) {
          scheduleBoundsEmit();
        }
      });

      const readyPayload: WidgetReadyPayload = {
        instanceId,
        windowLabel: currentWindow.label,
      };
      await emitTo('main', WIDGET_READY_EVENT, readyPayload);
      await emitBounds();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    void setup();

    return () => {
      mounted = false;
      if (boundsTimer.current !== null) {
        window.clearTimeout(boundsTimer.current);
      }
      if (ctrlDockTimer.current !== null) {
        window.clearTimeout(ctrlDockTimer.current);
      }
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      unlistenState?.();
      unlistenMoved?.();
      unlistenResized?.();
    };
  }, [currentWindow, emitBounds, instanceId, tryDockByCtrlDrop]);

  useEffect(() => {
    if (instance && instance.type === 'chat' && !magicCycleExecuted) {
      setIsPinned(true); // Chat começa automaticamente pinned
      console.log('[WidgetShell] Chat detectado, definindo como pinned automaticamente');

      // Ciclo mágico para habilitar resize sem decorations (apenas uma vez)
      const enableResizeWithoutDecorations = async () => {
        try {
          console.log('[WidgetShell] Iniciando ciclo mágico (única vez)...');
          setMagicCycleExecuted(true); // Marca como executado

          // 1. Pin/Off - liga decorations temporariamente
          await currentWindow.setDecorations(true);
          console.log('[WidgetShell] Step 1: Decorations ON');

          // 2. Delay mínimo para o Tauri processar (10ms)
          await new Promise(resolve => setTimeout(resolve, 10));

          // 3. Pin/On - desliga decorations, mas resize fica habilitado
          await currentWindow.setDecorations(false);
          console.log('[WidgetShell] Step 2: Decorations OFF (resize habilitado!)');

        } catch (error) {
          console.error('[WidgetShell] Erro no ciclo mágico:', error);
        }
      };

      // Executa o ciclo quase imediatamente (20ms)
      setTimeout(enableResizeWithoutDecorations, 20);
    }
  }, [instance, currentWindow, magicCycleExecuted]);

  const emitAction = useCallback(
    async (action: WidgetActionPayload) => {
      await emitTo('main', WIDGET_ACTION_EVENT, action);
    },
    [],
  );

  const menuItems = useMemo<ContextMenuItem[]>(() => {
    if (!instanceId || !isValidInstance(instanceId, instance)) {
      return [];
    }

    return [
      {
        id: 'widget-toggle-pin',
        label: isPinned ? '📌 Desfixar (Permitir Resize)' : '📌 Fixar (Modo Limpo)',
        onSelect: () => {
          void togglePinned();
        },
      },
      {
        id: 'widget-to-dock',
        label: 'Mover para Dock',
        onSelect: () => {
          void emitAction({
            instanceId,
            action: 'to-dock',
          });
          void currentWindow.close();
        },
      },
      {
        id: 'widget-remove',
        label: 'Remover',
        danger: true,
        onSelect: () => {
          void emitAction({
            instanceId,
            action: 'remove',
          });
          void currentWindow.close();
        },
      },
    ];
  }, [currentWindow, emitAction, instance, instanceId, isPinned, togglePinned]);

  if (!instanceId || !instance) {
    return (
      <main className={styles.root}>
        <div className={styles.loading}>Carregando widget...</div>
      </main>
    );
  }

  return (
    <main className={styles.root} onContextMenu={openContextMenu}>
      <div className={styles.surface}>
        <ModuleFrame
          instanceId={instance.id}
          moduleType={instance.type}
          title={instance.title}
          mode="widget"
          onContextMenu={(event) => openContextMenu(event)}
          className={styles.widgetFrame}
        >
          <ModuleRenderer
            instance={instance}
            mode="widget"
            onConfigChange={(patch) => {
              void emitAction({
                instanceId: instance.id,
                action: 'config',
                patch,
              });
            }}
          />
        </ModuleFrame>
      </div>

      <ContextMenu
        position={contextMenu}
        items={menuItems}
        onClose={closeContextMenu}
      />
    </main>
  );
}
