import { useEffect, useMemo, useRef, useState } from 'react';
import { getSupabaseClient } from '../backend/supabaseClient';
import {
  getModuleTypeDefinition,
  MODULE_TYPES,
  type ModuleMode,
  type ModuleType,
} from '../domain/moduleTypes';
import type { SearchAllProfileSummary } from '../searchAllEvents';
import { isTauriRuntime } from '../widgetRuntime';
import styles from './SearchAllOverlay.module.css';

interface SearchAllOverlayProps {
  open: boolean;
  showAccountActions: boolean;
  onClose: () => void;
  onEditProfile: () => void;
  onSignOut: () => void;
  onAddModule: (moduleType: ModuleType, mode: ModuleMode) => void;
  onOpenProfile: (profile: SearchAllProfileSummary) => void;
}

interface SearchAction {
  id: string;
  title: string;
  subtitle: string;
  searchText: string;
  disabled?: boolean;
  run: () => void;
}

interface ProfileSearchRow {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
}

const MAX_RESULTS = 8;
const PROFILE_RESULTS_LIMIT = 6;
const PROFILE_SEARCH_MIN_CHARS = 2;
const PROFILE_SEARCH_DEBOUNCE_MS = 220;

function sortByTitle(left: SearchAction, right: SearchAction): number {
  return left.title.localeCompare(right.title);
}

function normalizeProfileSearchTerm(rawQuery: string): string {
  const trimmed = rawQuery.trim().replace(/^@+/, '');
  return trimmed.replace(/\s+/g, ' ').slice(0, 40);
}

function sanitizeUsernameSearchTerm(term: string): string {
  return term
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9_.-]/gi, '')
    .slice(0, 24);
}

export default function SearchAllOverlay({
  open,
  showAccountActions,
  onClose,
  onEditProfile,
  onSignOut,
  onAddModule,
  onOpenProfile,
}: SearchAllOverlayProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [profileActions, setProfileActions] = useState<SearchAction[]>([]);
  const [searchingProfiles, setSearchingProfiles] = useState(false);
  const tauriRuntime = isTauriRuntime();

  const moduleActions = useMemo<SearchAction[]>(() => {
    const actions: SearchAction[] = MODULE_TYPES.map((type) => {
      const definition = getModuleTypeDefinition(type);
      const disabled = type === 'browser' && !tauriRuntime;
      return {
        id: `module-dock-${type}`,
        title: `Adicionar ${definition.title}`,
        subtitle: 'Adicionar no Dock',
        searchText: `${definition.title} ${type} modulo dock`,
        disabled,
        run: () => onAddModule(type, 'dock'),
      };
    });

    actions.push({
      id: 'module-nav-widget',
      title: 'Adicionar Nav (Widget)',
      subtitle: 'Criar Nav no modo Widget',
      searchText: 'nav widget modulo navegacao',
      run: () => onAddModule('nav', 'widget'),
    });

    return actions.sort(sortByTitle);
  }, [onAddModule, tauriRuntime]);

  const accountActions = useMemo<SearchAction[]>(() => {
    if (!showAccountActions) {
      return [];
    }

    return [
      {
        id: 'account-edit-profile',
        title: 'Editar perfil',
        subtitle: 'Abrir editor do perfil',
        searchText: 'perfil conta usuario editar',
        run: onEditProfile,
      },
      {
        id: 'account-sign-out',
        title: 'Sair da conta',
        subtitle: 'Encerrar sessao atual',
        searchText: 'logout sair conta sessao',
        run: onSignOut,
      },
    ];
  }, [onEditProfile, onSignOut, showAccountActions]);

  const normalizedQuery = query.trim().toLowerCase();
  const startsWithMention = normalizedQuery.startsWith('@');
  const profileSearchTerm = normalizeProfileSearchTerm(normalizedQuery);
  const shouldSearchProfiles = open
    && showAccountActions
    && profileSearchTerm.length >= PROFILE_SEARCH_MIN_CHARS;

  useEffect(() => {
    if (!shouldSearchProfiles) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let cancelled = false;
    const timerId = window.setTimeout(() => {
      void (async () => {
        const rowsById = new Map<string, ProfileSearchRow>();

        const appendRows = (rows: ProfileSearchRow[] | null | undefined) => {
          if (!rows || rows.length === 0) {
            return;
          }

          rows.forEach((row) => {
            if (!rowsById.has(row.id)) {
              rowsById.set(row.id, row);
            }
          });
        };

        const usernameTerm = sanitizeUsernameSearchTerm(profileSearchTerm);
        const displayTerm = profileSearchTerm.replace(/[%*]/g, '');

        setSearchingProfiles(true);

        if (usernameTerm.length > 0) {
          const { data: usernameData } = await client
            .from('profiles')
            .select('id,username,display_name,avatar_path')
            .ilike('username', `%${usernameTerm}%`)
            .limit(PROFILE_RESULTS_LIMIT);

          if (cancelled) {
            return;
          }

          appendRows((usernameData as ProfileSearchRow[] | null) ?? null);
        }

        if (displayTerm.length >= PROFILE_SEARCH_MIN_CHARS) {
          const { data: displayData } = await client
            .from('profiles')
            .select('id,username,display_name,avatar_path')
            .ilike('display_name', `%${displayTerm}%`)
            .limit(PROFILE_RESULTS_LIMIT);

          if (cancelled) {
            return;
          }

          appendRows((displayData as ProfileSearchRow[] | null) ?? null);
        }

        if (cancelled) {
          return;
        }

        const nextProfileActions: SearchAction[] = Array.from(rowsById.values())
          .slice(0, PROFILE_RESULTS_LIMIT)
          .map((row) => {
            const mention = `@${row.username}`;
            const display = row.display_name.trim().length > 0 ? row.display_name : 'Usuario';
            const avatarUrl = row.avatar_path
              ? client.storage.from('avatars').getPublicUrl(row.avatar_path).data.publicUrl
              : null;

            return {
              id: `profile-${row.id}`,
              title: mention,
              subtitle: `${display} - abrir no Feed`,
              searchText: `${mention} ${display} usuario perfil`,
              run: () => {
                onOpenProfile({
                  id: row.id,
                  username: row.username,
                  displayName: display,
                  avatarUrl,
                });
              },
            };
          });

        setProfileActions(nextProfileActions);
        setSearchingProfiles(false);
      })().catch(() => {
        if (!cancelled) {
          setProfileActions([]);
          setSearchingProfiles(false);
        }
      });
    }, PROFILE_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [onOpenProfile, profileSearchTerm, shouldSearchProfiles]);

  const allActions = useMemo<SearchAction[]>(() => {
    const searchableProfileActions = shouldSearchProfiles ? profileActions : [];

    if (startsWithMention) {
      return [...searchableProfileActions, ...moduleActions, ...accountActions];
    }

    return [...moduleActions, ...accountActions, ...searchableProfileActions];
  }, [accountActions, moduleActions, profileActions, shouldSearchProfiles, startsWithMention]);

  const filteredActions = useMemo<SearchAction[]>(() => {
    if (!open) {
      return [];
    }

    if (!normalizedQuery) {
      return allActions.slice(0, MAX_RESULTS);
    }

    return allActions
      .filter((action) => {
        return action.searchText.toLowerCase().includes(normalizedQuery)
          || action.title.toLowerCase().includes(normalizedQuery)
          || action.subtitle.toLowerCase().includes(normalizedQuery);
      })
      .slice(0, MAX_RESULTS);
  }, [allActions, normalizedQuery, open]);

  const boundedSelectedIndex = filteredActions.length === 0
    ? 0
    : Math.min(selectedIndex, filteredActions.length - 1);

  useEffect(() => {
    const openingNow = open && !wasOpenRef.current;
    wasOpenRef.current = open;

    if (!openingNow) {
      return;
    }

    const frameId = window.requestAnimationFrame(() => {
      setQuery('');
      setSelectedIndex(0);
      inputRef.current?.focus();
      inputRef.current?.select();
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (filteredActions.length === 0) {
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((current) => (current + 1) % filteredActions.length);
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((current) => (current - 1 + filteredActions.length) % filteredActions.length);
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        const selectedAction = filteredActions[boundedSelectedIndex];
        if (!selectedAction || selectedAction.disabled) {
          return;
        }

        selectedAction.run();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [boundedSelectedIndex, filteredActions, onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={() => {
        onClose();
      }}
    >
      <section
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label="Search all"
        onMouseDown={(event) => {
          event.stopPropagation();
        }}
      >
        <header className={styles.header}>
          <h2 className={styles.title}>SearchAll</h2>
          <span className={styles.shortcut}>Ctrl + Alt + Space</span>
        </header>

        <input
          ref={inputRef}
          className={styles.input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedIndex(0);
          }}
          placeholder="Pesquisar modulos, @username ou nome..."
          autoComplete="off"
          spellCheck={false}
        />

        <ul className={styles.results}>
          {filteredActions.length === 0 ? (
            <li className={styles.empty}>
              {shouldSearchProfiles && searchingProfiles
                ? 'Buscando usuarios...'
                : 'Nenhum resultado para a busca atual.'}
            </li>
          ) : (
            filteredActions.map((action, index) => (
              <li key={action.id}>
                <button
                  type="button"
                  className={index === boundedSelectedIndex ? styles.resultActive : styles.result}
                  disabled={action.disabled}
                  onMouseEnter={() => {
                    setSelectedIndex(index);
                  }}
                  onClick={() => {
                    if (action.disabled) {
                      return;
                    }
                    action.run();
                    onClose();
                  }}
                >
                  <span className={styles.resultTitle}>{action.title}</span>
                  <span className={styles.resultSubtitle}>{action.subtitle}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}

