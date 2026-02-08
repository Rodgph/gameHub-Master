import clsx from 'clsx';
import type { MouseEvent, ReactNode } from 'react';
import type { ModuleMode, ModuleType } from '../domain/moduleTypes';
import styles from './ModuleFrame.module.css';

interface ModuleFrameProps {
  instanceId: string;
  moduleType: ModuleType;
  title: string;
  mode: ModuleMode;
  onContextMenu: (event: MouseEvent, instanceId: string) => void;
  children: ReactNode;
  className?: string;
}

export default function ModuleFrame({
  instanceId,
  moduleType,
  title,
  mode,
  onContextMenu,
  children,
  className,
}: ModuleFrameProps) {
  const isWidget = mode === 'widget';

  return (
    <section
      className={clsx(styles.frame, className)}
      onContextMenu={(event) => onContextMenu(event, instanceId)}
      data-module-type={moduleType}
    >
      {isWidget ? (
        <header
          className={clsx(styles.header, 'widget-drag-handle')}
          data-tauri-drag-region="true"
        >
          <div className={styles.titleWrap}>
            <span className={styles.typeTag}>{moduleType}</span>
            <h3 className={styles.title}>{title}</h3>
          </div>
        </header>
      ) : null}

      <div className={styles.body}>{children}</div>
    </section>
  );
}
