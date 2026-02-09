import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './ControlsModule.module.css';

interface ControlAction {
  id: 'minimize' | 'maximize' | 'close' | 'settings';
  label: string;
  title: string;
  onPress: () => void;
  variant?: 'danger' | 'active';
}

export function ControlsModule({ instance, onConfigChange }: ModuleComponentProps) {
  const getActiveWindow = useCallback(() => {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  }, []);

  const settingsOpen = instance.config.settingsOpen === true;

  const invokeWindowCommand = useCallback((command: 'app_minimize' | 'app_toggle_maximize' | 'app_close') => {
    void invoke(command).catch((error) => {
      console.error(`[ControlsModule] Falha ao executar ${command}`, error);
    });
  }, []);

  const handleMinimize = useCallback(() => {
    const activeWindow = getActiveWindow();
    if (!activeWindow) {
      invokeWindowCommand('app_minimize');
      return;
    }

    void activeWindow.minimize().catch((error) => {
      console.error('[ControlsModule] Falha ao minimizar janela', error);
      invokeWindowCommand('app_minimize');
    });
  }, [getActiveWindow, invokeWindowCommand]);

  const handleToggleMaximize = useCallback(() => {
    const activeWindow = getActiveWindow();
    if (!activeWindow) {
      invokeWindowCommand('app_toggle_maximize');
      return;
    }

    void activeWindow.toggleMaximize().catch((error) => {
      console.error('[ControlsModule] Falha ao alternar maximizar', error);
      invokeWindowCommand('app_toggle_maximize');
    });
  }, [getActiveWindow, invokeWindowCommand]);

  const handleClose = useCallback(() => {
    const activeWindow = getActiveWindow();
    if (activeWindow) {
      void activeWindow.close().catch((error) => {
        console.error('[ControlsModule] Falha ao fechar janela', error);
        invokeWindowCommand('app_close');
      });
      return;
    }

    invokeWindowCommand('app_close');
    window.close();
  }, [getActiveWindow, invokeWindowCommand]);

  const handleSettings = useCallback(() => {
    onConfigChange({
      settingsOpen: !settingsOpen,
      settingsTouchedAt: Date.now(),
    });
  }, [onConfigChange, settingsOpen]);

  const actions: ControlAction[] = [
    {
      id: 'minimize',
      label: '-',
      title: 'Minimizar',
      onPress: handleMinimize,
    },
    {
      id: 'maximize',
      label: '+',
      title: 'Maximizar/Restaurar',
      onPress: handleToggleMaximize,
    },
    {
      id: 'close',
      label: 'x',
      title: 'Fechar',
      onPress: handleClose,
      variant: 'danger',
    },
    {
      id: 'settings',
      label: 's',
      title: 'Settings',
      onPress: handleSettings,
      variant: settingsOpen ? 'active' : undefined,
    },
  ];

  return (
    <div className={styles.controlsModule}>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          data-control={action.id}
          className={[
            styles.controlButton,
            action.variant === 'danger' ? styles.controlButtonDanger : '',
            action.variant === 'active' ? styles.controlButtonActive : '',
          ].filter(Boolean).join(' ')}
          title={action.title}
          aria-label={action.title}
          onClick={action.onPress}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
