import { useCallback, useMemo, useState } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './FeedModule.module.css';

const BASE_POSTS = [
  {
    id: '1',
    title: 'Patch 1.5 liberado',
    summary: 'Balanceamento em matchmaking e otimizacao de shaders.',
    category: 'updates',
    timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000),
    highlights: true,
  },
  {
    id: '2',
    title: 'Torneio semanal aberto',
    summary: 'Inscricoes para squads 3x3 vao ate sexta-feira.',
    category: 'events',
    timestamp: new Date(Date.now() - 5 * 60 * 60 * 1000),
    highlights: false,
  },
  {
    id: '3',
    title: 'Roadmap de fevereiro',
    summary: 'Novas arenas, ranking cooperativo e guild tools.',
    category: 'announcements',
    timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000),
    highlights: true,
  },
  {
    id: '4',
    title: 'Nova skin exclusiva',
    summary: 'Colecao limitada disponivel ate final do mes.',
    category: 'shop',
    timestamp: new Date(Date.now() - 48 * 60 * 60 * 1000),
    highlights: false,
  },
];

const CATEGORY_ICONS = {
  updates: '🔧',
  events: '🏆',
  announcements: '📢',
  shop: '🛍️',
};

type FeedTab = 'feed' | 'profile';

const formatTimestamp = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) return 'Agora';
  if (diffHours < 24) return `${diffHours}h atras`;
  return `${diffDays}d atras`;
};

function readTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function getProfileInitials(displayName: string, username: string): string {
  const source = displayName.length > 0 ? displayName : username;
  if (source.length === 0) {
    return '?';
  }

  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  return source.slice(0, 2).toUpperCase();
}

export function FeedModule({ instance, onConfigChange }: ModuleComponentProps) {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const onlyHighlights = instance.config.onlyHighlights === true;
  const activeTab: FeedTab = instance.config.feedActiveTab === 'profile' ? 'profile' : 'feed';

  const profileDisplayName = readTrimmedString(instance.config.profileDisplayName);
  const profileUsername = readTrimmedString(instance.config.profileUsername).replace(/^@+/, '');
  const profileAvatarUrlRaw = readTrimmedString(instance.config.profileAvatarUrl);
  const profileAvatarUrl = profileAvatarUrlRaw.length > 0 ? profileAvatarUrlRaw : null;

  const hasProfileData = profileDisplayName.length > 0 || profileUsername.length > 0 || Boolean(profileAvatarUrl);
  const profileName = profileDisplayName.length > 0
    ? profileDisplayName
    : profileUsername.length > 0
      ? `@${profileUsername}`
      : 'Perfil';
  const profileHandle = profileUsername.length > 0 ? `@${profileUsername}` : 'Sem @username';
  const profileInitials = useMemo(
    () => getProfileInitials(profileDisplayName, profileUsername),
    [profileDisplayName, profileUsername],
  );

  const toggleHighlights = useCallback(() => {
    onConfigChange({ onlyHighlights: !onlyHighlights });
  }, [onlyHighlights, onConfigChange]);

  const setTab = useCallback((nextTab: FeedTab) => {
    if (activeTab === nextTab) {
      return;
    }

    onConfigChange({ feedActiveTab: nextTab });
  }, [activeTab, onConfigChange]);

  const filteredPosts = BASE_POSTS.filter((post) => {
    const highlightsMatch = onlyHighlights ? post.highlights : true;
    const categoryMatch = selectedCategory ? post.category === selectedCategory : true;
    return highlightsMatch && categoryMatch;
  });

  const categories = Array.from(new Set(BASE_POSTS.map((post) => post.category)));

  return (
    <div className={styles.feedModule}>
      <div className={styles.tabRow}>
        <button
          type="button"
          className={activeTab === 'feed' ? styles.tabButtonActive : styles.tabButton}
          onClick={() => setTab('feed')}
        >
          Feed
        </button>
        <button
          type="button"
          className={activeTab === 'profile' ? styles.tabButtonActive : styles.tabButton}
          onClick={() => setTab('profile')}
        >
          Perfil
        </button>
      </div>

      {activeTab === 'feed' ? (
        <>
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
        </>
      ) : (
        <div className={styles.profilePanel}>
          {hasProfileData ? (
            <article className={styles.profileCard}>
              {profileAvatarUrl ? (
                <img
                  src={profileAvatarUrl}
                  alt={profileName}
                  className={styles.profileAvatar}
                />
              ) : (
                <div className={styles.profileAvatarFallback}>
                  {profileInitials}
                </div>
              )}

              <div className={styles.profileContent}>
                <h3>{profileName}</h3>
                <p>{profileHandle}</p>
              </div>
            </article>
          ) : (
            <div className={styles.profileEmpty}>
              Pesquise por um usuario no SearchAll para abrir o perfil aqui.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

