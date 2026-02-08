import type { ModuleComponentProps } from '../types';
import styles from './LivestreamModule.module.css';

export function LivestreamModule({ instance, onConfigChange }: ModuleComponentProps) {
  const channel = typeof instance.config.channel === 'string' ? instance.config.channel : 'Main Stage';

  return (
    <div className={styles.livestreamModule}>
      <div className={styles.videoFrame}>
        <div className={styles.liveBadge}>LIVE</div>
        <div className={styles.channel}>{channel}</div>
      </div>

      <div className={styles.controls}>
        <button type="button" onClick={() => onConfigChange({ channel: 'Main Stage' })}>
          Main Stage
        </button>
        <button type="button" onClick={() => onConfigChange({ channel: 'Arena B' })}>
          Arena B
        </button>
        <button type="button" onClick={() => onConfigChange({ channel: 'Creator Hub' })}>
          Creator Hub
        </button>
      </div>
    </div>
  );
}
