import { useState } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './ChatModule.module.css';

const FALLBACK_MESSAGES = [
  'Squad online em 5 minutos.',
  'Atualizando patch notes da comunidade.',
  'Novo evento ativo no servidor principal.',
];

function readMessages(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return FALLBACK_MESSAGES;
  }

  const list = value.filter((item): item is string => typeof item === 'string');
  return list.length > 0 ? list : FALLBACK_MESSAGES;
}

export function ChatModule({ instance, onConfigChange }: ModuleComponentProps) {
  const [draft, setDraft] = useState('');
  const messages = readMessages(instance.config.messages);

  const sendMessage = () => {
    const value = draft.trim();
    if (!value) {
      return;
    }

    onConfigChange({
      messages: [...messages, value].slice(-8),
    });
    setDraft('');
  };

  return (
    <div className={styles.chatModule}>
      <div className={styles.messages}>
        {messages.map((message, index) => (
          <div key={`${instance.id}-msg-${index}`} className={styles.messageBubble}>
            {message}
          </div>
        ))}
      </div>
      <div className={styles.composer}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              sendMessage();
            }
          }}
          placeholder="Enviar mensagem"
          className={styles.input}
        />
        <button type="button" onClick={sendMessage} className={styles.sendButton}>
          Enviar
        </button>
      </div>
    </div>
  );
}
