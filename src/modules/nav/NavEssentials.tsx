import type { KeyboardEvent } from 'react';
import styles from './NavEssentials.module.css';

export interface NavEssentialItem {
  id: string;
  title: string;
  shortLabel: string;
  active?: boolean;
  onSelect: () => void;
}

interface NavEssentialsProps {
  items: NavEssentialItem[];
}

function handleKeyActivation(event: KeyboardEvent<HTMLDivElement>, onSelect: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return;
  }

  event.preventDefault();
  onSelect();
}

export default function NavEssentials({ items }: NavEssentialsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className={styles.essentials} aria-label="Navegacao essencial">
      {items.map((item) => (
        <div
          key={item.id}
          role="button"
          tabIndex={0}
          className={item.active ? styles.itemActive : styles.item}
          title={item.title}
          aria-label={item.title}
          onClick={item.onSelect}
          onKeyDown={(event) => handleKeyActivation(event, item.onSelect)}
        >
          {item.shortLabel}
        </div>
      ))}
    </div>
  );
}

