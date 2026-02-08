import clsx from 'clsx';
import { createPortal } from 'react-dom';
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ModuleComponentProps } from '../types';
import styles from './FavoriteModule.module.css';

const DEFAULT_FAVORITES = [
  'Helldivers 2',
  "Baldur's Gate 3",
  'Valorant',
  'Discord',
  'Steam',
];
const DRAG_ACTIVATION_DISTANCE = 6;

interface PointerReorderState {
  favId: string;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  cardWidth: number;
  cardHeight: number;
  active: boolean;
}

function readFavoriteItems(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return DEFAULT_FAVORITES;
  }

  const unique: string[] = [];
  value.forEach((item) => {
    if (typeof item !== 'string') {
      return;
    }

    const trimmed = item.trim();
    if (!trimmed || unique.includes(trimmed)) {
      return;
    }

    unique.push(trimmed);
  });

  return unique.length > 0 ? unique : DEFAULT_FAVORITES;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }

  return true;
}

function reorderFavorites(items: string[], activeId: string, overId: string): string[] {
  const fromIndex = items.indexOf(activeId);
  const toIndex = items.indexOf(overId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return items;
  }

  const reordered = [...items];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);
  return reordered;
}

export function FavoriteModule({ instance, onConfigChange }: ModuleComponentProps) {
  const favorites = useMemo(
    () => readFavoriteItems(instance.config.items),
    [instance.config.items],
  );
  const selected = (
    typeof instance.config.selected === 'string' && favorites.includes(instance.config.selected)
      ? instance.config.selected
      : favorites[0]
  );

  const [draftItems, setDraftItems] = useState<string[] | null>(null);
  const [draggingFavorite, setDraggingFavorite] = useState<string | null>(null);
  const [dragGhostStyle, setDragGhostStyle] = useState<CSSProperties | null>(null);

  const pointerReorderRef = useRef<PointerReorderState | null>(null);
  const favoritesRef = useRef<string[]>(favorites);
  const draftItemsRef = useRef<string[] | null>(null);
  const suppressClickRef = useRef(false);

  const visibleItems = draftItems ?? favorites;

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  useEffect(() => {
    draftItemsRef.current = draftItems;
  }, [draftItems]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const session = pointerReorderRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }

      const deltaX = event.clientX - session.startX;
      const deltaY = event.clientY - session.startY;

      if (!session.active) {
        if (Math.hypot(deltaX, deltaY) < DRAG_ACTIVATION_DISTANCE) {
          return;
        }

        session.active = true;
        setDraggingFavorite(session.favId);
        setDraftItems(favoritesRef.current);
      }

      setDragGhostStyle({
        width: `${session.cardWidth}px`,
        height: `${session.cardHeight}px`,
        transform: `translate3d(${Math.round(event.clientX - session.offsetX)}px, ${Math.round(event.clientY - session.offsetY)}px, 0)`,
      });

      const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const overCard = target?.closest('[data-favorite-id]') as HTMLElement | null;
      const overId = overCard?.dataset.favoriteId;
      if (!overId || overId === session.favId) {
        return;
      }

      setDraftItems((current) => {
        const source = current ?? favoritesRef.current;
        const reordered = reorderFavorites(source, session.favId, overId);
        return arraysEqual(source, reordered) ? source : reordered;
      });
    };

    const handlePointerEnd = (event: PointerEvent) => {
      const session = pointerReorderRef.current;
      if (!session || event.pointerId !== session.pointerId) {
        return;
      }

      pointerReorderRef.current = null;
      const wasActive = session.active;
      const nextItems = draftItemsRef.current ?? favoritesRef.current;

      if (wasActive) {
        if (!arraysEqual(favoritesRef.current, nextItems)) {
          const nextSelected = nextItems.includes(selected) ? selected : nextItems[0];
          onConfigChange({
            items: nextItems,
            selected: nextSelected,
          });
        }

        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      setDraggingFavorite(null);
      setDragGhostStyle(null);
      setDraftItems(null);
      draftItemsRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [onConfigChange, selected]);

  const handleFavoritePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, favId: string) => {
    if (event.button !== 0) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    pointerReorderRef.current = {
      favId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      cardWidth: rect.width,
      cardHeight: rect.height,
      active: false,
    };
  };

  const handleFavoriteClick = (favId: string) => {
    if (suppressClickRef.current || pointerReorderRef.current?.active) {
      return;
    }

    onConfigChange({ selected: favId });
  };

  const dragGhost = useMemo(() => {
    if (!draggingFavorite || !dragGhostStyle) {
      return null;
    }

    return createPortal(
      <div className={styles.favoriteDragGhost} style={dragGhostStyle}>
        <strong>{draggingFavorite}</strong>
      </div>,
      document.body,
    );
  }, [dragGhostStyle, draggingFavorite]);

  return (
    <div className={styles.favoriteModule}>
      <div className={styles.hero}>
        <span>Destaque atual</span>
        <strong>{selected}</strong>
      </div>

      <div className={styles.grid}>
        {visibleItems.map((item) => (
          <button
            key={item}
            type="button"
            data-favorite-id={item}
            className={clsx(
              item === selected ? styles.activeCard : styles.card,
              draggingFavorite === item && styles.draggingCard,
            )}
            onPointerDown={(event) => handleFavoritePointerDown(event, item)}
            onClick={() => handleFavoriteClick(item)}
          >
            {item}
          </button>
        ))}
      </div>

      {dragGhost}
    </div>
  );
}
