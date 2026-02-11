import { useState } from 'react';
import styles from './ChatProfile.module.css';

export interface ChatProfileProps {
  userName?: string;
  userAvatar?: string;
  onSendMessage?: (message: string) => void;
}

export default function ChatProfile({ 
  userName = "Usuário", 
  userAvatar,
  onSendMessage 
}: ChatProfileProps) {
  const [message, setMessage] = useState('');

  const handleSendMessage = () => {
    const trimmedMessage = message.trim();
    if (trimmedMessage && onSendMessage) {
      onSendMessage(trimmedMessage);
      setMessage('');
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div className={styles.chatProfile}>
      <div className={styles.userInfo}>
        <div className={styles.avatar}>
          {userAvatar ? (
            <img src={userAvatar} alt={userName} className={styles.avatarImage} />
          ) : (
            <div className={styles.avatarPlaceholder}>
              {userName.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <div className={styles.userDetails}>
          <h3 className={styles.userName}>{userName}</h3>
          <span className={styles.userStatus}>Online</span>
        </div>
      </div>
      
      <div className={styles.messageArea}>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyPress={handleKeyPress}
          placeholder="Digite sua mensagem..."
          className={styles.messageInput}
          rows={3}
        />
        <button 
          onClick={handleSendMessage}
          disabled={!message.trim()}
          className={styles.sendButton}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M2.01 21L23 12 2.01 3 2 10l15.66 8z"/>
          </svg>
          Enviar
        </button>
      </div>
    </div>
  );
}
