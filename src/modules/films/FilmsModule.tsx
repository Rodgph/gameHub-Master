import type { ModuleComponentProps } from '../types';
import styles from './FilmsModule.module.css';

const FILMS = ['Arcadia Run', 'Frontline Zero', 'Nightwatch Echo', 'Red Horizon'];

export function FilmsModule({ instance, onConfigChange }: ModuleComponentProps) {
  const featured = typeof instance.config.featured === 'string' ? instance.config.featured : FILMS[0];

  return (
    <div className={styles.filmsModule}>
      <div className={styles.featuredCard}>
        <span>Destaque da semana</span>
        <strong>{featured}</strong>
      </div>

      <div className={styles.catalog}>
        {FILMS.map((film) => (
          <button
            key={film}
            type="button"
            className={film === featured ? styles.catalogActive : styles.catalogButton}
            onClick={() => onConfigChange({ featured: film })}
          >
            {film}
          </button>
        ))}
      </div>
    </div>
  );
}
