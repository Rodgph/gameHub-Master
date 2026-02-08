import type { ModuleComponentProps } from '../types';
import styles from './VideosModule.module.css';

const VIDEOS = ['Daily highlights', 'Top plays', 'Esports recap', 'Patch breakdown'];

export function VideosModule({ instance, onConfigChange }: ModuleComponentProps) {
  const activeVideo = typeof instance.config.activeVideo === 'string' ? instance.config.activeVideo : VIDEOS[0];

  return (
    <div className={styles.videosModule}>
      <div className={styles.preview}>
        <span className={styles.badge}>PiP</span>
        <strong>{activeVideo}</strong>
      </div>

      <div className={styles.videoList}>
        {VIDEOS.map((video) => (
          <button
            key={video}
            type="button"
            className={video === activeVideo ? styles.videoActive : styles.videoButton}
            onClick={() => onConfigChange({ activeVideo: video })}
          >
            {video}
          </button>
        ))}
      </div>
    </div>
  );
}
