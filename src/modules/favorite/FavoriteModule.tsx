import { useCallback, useEffect, useState } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './FavoriteModule.module.css';

interface FavoriteApp {
  id: string;
  name: string;
  path: string;
  type: 'exe' | 'steam';
}

export function FavoriteModule({ instance, onConfigChange }: ModuleComponentProps) {
  const [apps, setApps] = useState<FavoriteApp[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Carregar apps salvos
  useEffect(() => {
    // Forçar limpeza completa - ignorar dados antigos
    if (instance.config.apps && Array.isArray(instance.config.apps) && instance.config.apps.length > 0) {
      // Limpar configuração antiga e resetar
      onConfigChange({ apps: [] });
      setApps([]);
    } else {
      setApps([]);
    }
  }, [instance.config.apps, onConfigChange]);

  // Salvar apps
  const saveApps = useCallback((newApps: FavoriteApp[]) => {
    setApps(newApps);
    onConfigChange({ apps: newApps });
  }, [onConfigChange]);

  // Validar arquivo .exe
  const isExeFile = (fileName: string): boolean => {
    return fileName.toLowerCase().endsWith('.exe');
  };

  // Validar jogo Steam
  const isSteamGame = (filePath: string): boolean => {
    return filePath.toLowerCase().includes('steam') &&
      (filePath.toLowerCase().includes('steamapps') ||
        filePath.toLowerCase().includes('common'));
  };

  // Extrair nome do arquivo
  const extractAppName = (filePath: string): string => {
    const parts = filePath.split(/[/\\]/);
    const fileName = parts[parts.length - 1];

    if (fileName.endsWith('.exe')) {
      return fileName.replace('.exe', '');
    }

    if (isSteamGame(filePath)) {
      const steamAppsIndex = filePath.toLowerCase().indexOf('steamapps');
      if (steamAppsIndex !== -1) {
        const afterSteamApps = filePath.substring(steamAppsIndex + 10);
        const parts = afterSteamApps.split(/[/\\]/);
        if (parts.length >= 2 && parts[0].toLowerCase() === 'common') {
          return parts[1];
        }
      }
    }

    return fileName;
  };

  // Lidar com drag and drop
  const handleDrop = useCallback(async (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);

    const files = Array.from(event.dataTransfer.files);
    const newApps: FavoriteApp[] = [];

    for (const file of files) {
      // Tentar obter o path de diferentes formas
      const filePath = (file as any).path ||
        (file as any).webkitRelativePath ||
        file.name;

      if (isExeFile(file.name) || isSteamGame(filePath)) {
        const appName = extractAppName(filePath);

        const app: FavoriteApp = {
          id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
          name: appName,
          path: filePath,
          type: isExeFile(file.name) ? 'exe' : 'steam'
        };
        newApps.push(app);
      }
    }

    if (newApps.length > 0) {
      saveApps([...apps, ...newApps]);
    }
  }, [apps, saveApps]);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
  }, []);

  const handleDragEnter = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
  }, []);

  return (
    <div className={styles.favoriteModule}>
      <div
        className={`${styles.dropZone} ${isDragging ? styles.dropZoneActive : ''}`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
      >
        {isDragging ? (
          <div className={styles.dropMessage}>
            <span>Solte os arquivos aqui</span>
          </div>
        ) : (
          <div className={styles.emptyState}>
            <span>Arraste e solte arquivos .exe ou jogos Steam aqui</span>
          </div>
        )}
      </div>
    </div>
  );
}
