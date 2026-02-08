import type { ModuleComponentProps } from '../types';
import styles from './FeedModule.module.css';

const BASE_POSTS = [
  {
    title: 'Patch 1.5 liberado',
    summary: 'Balanceamento em matchmaking e otimização de shaders.',
  },
  {
    title: 'Torneio semanal aberto',
    summary: 'Inscricoes para squads 3x3 vao ate sexta-feira.',
  },
  {
    title: 'Roadmap de fevereiro',
    summary: 'Novas arenas, ranking cooperativo e guild tools.',
  },
];

export function FeedModule({ instance, onConfigChange }: ModuleComponentProps) {
  const onlyHighlights = instance.config.onlyHighlights === true;

  return (
    <div className={styles.feedModule}>
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.filterButton}
          onClick={() => onConfigChange({ onlyHighlights: !onlyHighlights })}
        >
          {onlyHighlights ? 'Mostrando destaques' : 'Mostrar so destaques'}
        </button>
      </div>

      <div className={styles.feedList}>
        {BASE_POSTS.filter((_, index) => (onlyHighlights ? index < 2 : true)).map((post) => (
          <article key={post.title} className={styles.feedCard}>
            <h3>{post.title}</h3>
            <p>{post.summary}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
