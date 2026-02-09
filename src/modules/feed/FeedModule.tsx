import { useCallback, useState } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './FeedModule.module.css';

const BASE_POSTS = [
  {
    id: '1',
    title: 'Patch 1.5 liberado',
    summary: 'Balanceamento em matchmaking e otimização de shaders.',
    category: 'updates',
    timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 horas atrás
    highlights: true,
  },
  {
    id: '2',
    title: 'Torneio semanal aberto',
    summary: 'Inscricoes para squads 3x3 vao ate sexta-feira.',
    category: 'events',
    timestamp: new Date(Date.now() - 5 * 60 * 60 * 1000), // 5 horas atrás
    highlights: false,
  },
  {
    id: '3',
    title: 'Roadmap de fevereiro',
    summary: 'Novas arenas, ranking cooperativo e guild tools.',
    category: 'announcements',
    timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000), // 1 dia atrás
    highlights: true,
  },
  {
    id: '4',
    title: 'Nova skin exclusiva',
    summary: 'Coleção limitada disponível até final do mês.',
    category: 'shop',
    timestamp: new Date(Date.now() - 48 * 60 * 60 * 1000), // 2 dias atrás
    highlights: false,
  },
];

const CATEGORY_ICONS = {
  updates: '🔧',
  events: '🏆',
  announcements: '📢',
  shop: '🛍️',
};

const formatTimestamp = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) return 'Agora';
  if (diffHours < 24) return `${diffHours}h atrás`;
  return `${diffDays}d atrás`;
};

export function FeedModule({ instance, onConfigChange }: ModuleComponentProps) {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const onlyHighlights = instance.config.onlyHighlights === true;

  const toggleHighlights = useCallback(() => {
    onConfigChange({ onlyHighlights: !onlyHighlights });
  }, [onlyHighlights, onConfigChange]);

  const filteredPosts = BASE_POSTS.filter((post) => {
    const highlightsMatch = onlyHighlights ? post.highlights : true;
    const categoryMatch = selectedCategory ? post.category === selectedCategory : true;
    return highlightsMatch && categoryMatch;
  });

  const categories = Array.from(new Set(BASE_POSTS.map(post => post.category)));

  return (
    <div className={styles.feedModule}>
      <div className={styles.toolbar}>
        <div className={styles.categoryFilters}>
          <button
            type="button"
            className={`${styles.categoryButton} ${selectedCategory === null ? styles.categoryActive : ''}`}
            onClick={() => setSelectedCategory(null)}
            title="Todos os posts"
          >
            📰
          </button>
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              className={`${styles.categoryButton} ${selectedCategory === category ? styles.categoryActive : ''}`}
              onClick={() => setSelectedCategory(category)}
              title={`Categoria: ${category}`}
            >
              {CATEGORY_ICONS[category as keyof typeof CATEGORY_ICONS]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`${styles.filterButton} ${onlyHighlights ? styles.filterActive : ''}`}
          onClick={toggleHighlights}
          title={onlyHighlights ? 'Mostrar todos os posts' : 'Mostrar apenas destaques'}
        >
          ⭐
        </button>
      </div>

      <div className={styles.feedList}>
        {filteredPosts.map((post) => (
          <article key={post.id} className={`${styles.feedCard} ${post.highlights ? styles.feedCardHighlight : ''}`}>
            <div className={styles.feedCardHeader}>
              <span className={styles.feedCardCategory}>
                {CATEGORY_ICONS[post.category as keyof typeof CATEGORY_ICONS]}
              </span>
              <span className={styles.feedCardTimestamp}>
                {formatTimestamp(post.timestamp)}
              </span>
            </div>
            <h3>{post.title}</h3>
            <p>{post.summary}</p>
            {post.highlights && (
              <div className={styles.feedCardBadge}>⭐ Destaque</div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
