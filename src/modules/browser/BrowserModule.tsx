import { useEffect, useState } from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './BrowserModule.module.css';

function normalizeUrl(raw: string): string {
  const value = raw.trim();
  if (!value) {
    return 'https://store.steampowered.com';
  }

  if (value.startsWith('http://') || value.startsWith('https://')) {
    return value;
  }

  return `https://${value}`;
}

export function BrowserModule({ instance, onConfigChange }: ModuleComponentProps) {
  const currentUrl =
    typeof instance.config.url === 'string' ? instance.config.url : 'https://store.steampowered.com';
  const [inputValue, setInputValue] = useState(currentUrl);

  useEffect(() => {
    setInputValue(currentUrl);
  }, [currentUrl]);

  return (
    <div className={styles.browserModule}>
      <div className={styles.toolbar}>
        <input
          className={styles.input}
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              onConfigChange({ url: normalizeUrl(inputValue) });
            }
          }}
          placeholder="Digite uma URL"
        />
        <button
          type="button"
          className={styles.goButton}
          onClick={() => onConfigChange({ url: normalizeUrl(inputValue) })}
        >
          Ir
        </button>
      </div>

      <div className={styles.preview}>
        <span>Endereco ativo</span>
        <strong>{currentUrl}</strong>
        <p>Modo web future-proof: este modulo preserva URL por instancia e funciona no desktop ou navegador.</p>
      </div>
    </div>
  );
}
