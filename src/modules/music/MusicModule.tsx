import type { ModuleComponentProps } from '../types';
import styles from './MusicModule.module.css';

const PLAYLIST = ['Ambient Circuit', 'Hyper Drift', 'Neon Dunes', 'After Raid'];

export function MusicModule({ instance, onConfigChange }: ModuleComponentProps) {
  const selectedTrack = typeof instance.config.track === 'string' ? instance.config.track : PLAYLIST[0];
  const muted = instance.config.muted === true;

  return (
    <div className={styles.musicModule}>
      <div className={styles.nowPlaying}>
        <span className={styles.label}>Tocando agora</span>
        <strong>{selectedTrack}</strong>
      </div>

      <div className={styles.trackList}>
        {PLAYLIST.map((track) => (
          <button
            key={track}
            type="button"
            className={track === selectedTrack ? styles.trackActive : styles.trackButton}
            onClick={() => onConfigChange({ track })}
          >
            {track}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={styles.toggleMute}
        onClick={() => onConfigChange({ muted: !muted })}
      >
        {muted ? 'Ativar audio' : 'Silenciar'}
      </button>
    </div>
  );
}
