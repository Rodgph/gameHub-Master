import { useState, useRef, useEffect } from 'react';
import { CarroselStories } from './CarroselStories';
import styles from './ChatHome.module.css';

export interface ChatHomeProps {
  onSelectUser?: (user: { name: string; avatar?: string }) => void;
}

export default function ChatHome({ onSelectUser }: ChatHomeProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [hasStories, setHasStories] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [filteredSuggestions, setFilteredSuggestions] = useState<{ name: string; avatar?: string }[]>([]);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mockUsers = [
    { name: 'Lana', avatar: './image-1.png' },
    { name: 'Carlos', avatar: undefined },
    { name: 'Ana', avatar: undefined },
    { name: 'Pedro', avatar: undefined },
    { name: 'Maria', avatar: undefined },
    { name: 'João', avatar: undefined },
  ];

  // Detecta @ e filtra usuários para sugestões
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchQuery(value);

    // Verifica se o último caractere é @ ou se estamos no meio de uma menção
    const cursorPos = e.target.selectionStart || 0;
    const textBeforeCursor = value.substring(0, cursorPos);

    // Encontra o último @ antes do cursor
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');

    if (lastAtIndex !== -1) {
      // Verifica se não há espaços entre o @ e o cursor
      const textAfterAt = textBeforeCursor.substring(lastAtIndex + 1);
      if (!textAfterAt.includes(' ')) {
        setMentionStart(lastAtIndex);

        // Filtra usuários que começam com o texto após o @
        const searchTerm = textAfterAt.toLowerCase();
        const suggestions = mockUsers.filter(user =>
          user.name.toLowerCase().startsWith(searchTerm)
        );

        setFilteredSuggestions(suggestions);
        setShowSuggestions(suggestions.length > 0);
      } else {
        setShowSuggestions(false);
        setMentionStart(null);
      }
    } else {
      setShowSuggestions(false);
      setMentionStart(null);
    }
  };

  // Seleciona uma sugestão de usuário
  const selectUser = (user: { name: string; avatar?: string }) => {
    if (mentionStart !== null) {
      const beforeMention = searchQuery.substring(0, mentionStart);
      const afterMention = searchQuery.substring(mentionStart + 1 + searchQuery.substring(mentionStart + 1).split(' ')[0].length);
      const newQuery = `${beforeMention}@${user.name} ${afterMention}`;
      setSearchQuery(newQuery);
      setShowSuggestions(false);
      setMentionStart(null);

      // Foca no input e move o cursor para depois da menção
      setTimeout(() => {
        if (inputRef.current) {
          const newCursorPos = beforeMention.length + user.name.length + 2; // +2 por @ e espaço
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
        }
      }, 0);
    }
  };

  // Fecha sugestões ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (inputRef.current && !inputRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filtra usuários para a lista principal (só se não estiver em modo de menção)
  const filteredUsers = mockUsers.filter(user =>
    !showSuggestions && user.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className={styles.chatHome}>
      <div className={styles.header}>
        <div className={styles.searchContainer}>
          <input
            ref={inputRef}
            type="text"
            placeholder="Buscar conversas ou digite @ para mencionar..."
            value={searchQuery}
            onChange={handleInputChange}
            className={styles.searchInput}
          />

          {showSuggestions && (
            <div className={styles.suggestions}>
              {filteredSuggestions.map((user) => (
                <div
                  key={user.name}
                  className={styles.suggestionItem}
                  onClick={() => selectUser(user)}
                >
                  <div className={styles.suggestionAvatar}>
                    {user.avatar ? (
                      <img src={user.avatar} alt={user.name} />
                    ) : (
                      <div className={styles.avatarPlaceholder}>
                        {user.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <span className={styles.suggestionName}>@{user.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={styles.iconButton}
          title="Mensagens favoritas"
          aria-label="Mensagens favoritas"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
          </svg>
        </button>

        <button
          type="button"
          className={styles.iconButton}
          title="Configurações"
          aria-label="Configurações"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.07-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.74,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.07,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.44-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.47-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z" />
          </svg>
        </button>
      </div>

      {hasStories && <CarroselStories />}

      <div className={styles.userList}>
        {filteredUsers.map((user) => (
          <div
            key={user.name}
            className={styles.userItem}
            onClick={() => onSelectUser?.(user)}
          >
            <div className={styles.userAvatar}>
              {user.avatar ? (
                <img src={user.avatar} alt={user.name} />
              ) : (
                <div className={styles.avatarPlaceholder}>
                  {user.name.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            <div className={styles.userInfo}>
              <div className={styles.userName}>{user.name}</div>
              <div className={styles.lastMessage}>Última mensagem...</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
