import { useState } from 'react';
import ChatHome from './components/ChatHome';
import ChatProfile from './components/ChatProfile';
import styles from './ChatModule.module.css';

interface Message {
  id: string;
  text: string;
  timestamp: Date;
  sender: 'user' | 'other';
}

export function ChatModule() {
  const [currentView, setCurrentView] = useState<'home' | 'chat'>('home');
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedUser, setSelectedUser] = useState<{ name: string; avatar?: string } | null>(null);

  const handleSendMessage = (text: string) => {
    const newMessage: Message = {
      id: Date.now().toString(),
      text,
      timestamp: new Date(),
      sender: 'user'
    };

    setMessages(prev => [...prev, newMessage]);

    // Simulação de resposta após 1 segundo
    setTimeout(() => {
      const response: Message = {
        id: (Date.now() + 1).toString(),
        text: `Recebi sua mensagem: "${text}"`,
        timestamp: new Date(),
        sender: 'other'
      };
      setMessages(prev => [...prev, response]);
    }, 1000);
  };

  const handleSelectUser = (user: { name: string; avatar?: string }) => {
    setSelectedUser(user);
    setCurrentView('chat');
    setMessages([]); // Limpa mensagens ao trocar de usuário
  };

  if (currentView === 'home') {
    return (
      <div className={styles.chatModule}>
        <ChatHome onSelectUser={handleSelectUser} />
      </div>
    );
  }

  return (
    <div className={styles.chatModule}>
      <div className={styles.chatContainer}>
        <div className={styles.messagesContainer}>
          {messages.map((message) => (
            <div
              key={message.id}
              className={`${styles.message} ${styles[message.sender]}`}
            >
              <div className={styles.messageContent}>
                {message.text}
              </div>
              <div className={styles.messageTime}>
                {message.timestamp.toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </div>
            </div>
          ))}
        </div>

        <ChatProfile
          userName={selectedUser?.name}
          userAvatar={selectedUser?.avatar}
          onSendMessage={handleSendMessage}
        />
      </div>
    </div>
  );
}
