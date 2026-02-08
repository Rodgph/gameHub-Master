import clsx from 'clsx';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import styles from './ContextMenu.module.css';

export interface ContextMenuItem {
  id: string;
  label: string;
  onSelect?: () => void;
  submenu?: ContextMenuItem[];
  disabled?: boolean;
  danger?: boolean;
}

interface ContextMenuProps {
  position: { x: number; y: number } | null;
  items: ContextMenuItem[];
  onClose: () => void;
}

interface MenuListProps {
  items: ContextMenuItem[];
  onClose: () => void;
  precomputeKey: string | null;
}

interface MenuItemNodeProps {
  item: ContextMenuItem;
  onClose: () => void;
  precomputeKey: string | null;
}

interface SubmenuPlacement {
  openLeft: boolean;
  openUp: boolean;
  maxWidth: number;
  maxHeight: number;
  minWidth: number;
}

interface ViewportBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface LayoutState {
  position: { x: number; y: number } | null;
  key: string | null;
}

const CONTEXT_MENU_POINTER_OFFSET = 2;

function getViewportBounds(): ViewportBounds {
  const doc = document.documentElement;
  const width = Math.max(doc.clientWidth, window.innerWidth || 0);
  const height = Math.max(doc.clientHeight, window.innerHeight || 0);

  return {
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
  };
}

function clampValue(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function buildItemsSignature(items: ContextMenuItem[]): string {
  return items
    .map((item) => `${item.id}:${item.submenu ? buildItemsSignature(item.submenu) : ''}`)
    .join('|');
}

function MenuItemNode({ item, onClose, precomputeKey }: MenuItemNodeProps) {
  const hasSubmenu = Boolean(item.submenu && item.submenu.length > 0);
  const itemRef = useRef<HTMLLIElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<SubmenuPlacement>({
    openLeft: false,
    openUp: false,
    maxWidth: 320,
    maxHeight: 420,
    minWidth: 230,
  });

  const updateSubmenuPlacement = useCallback(() => {
    if (!hasSubmenu) {
      return;
    }

    const itemElement = itemRef.current;
    const submenuElement = submenuRef.current;
    if (!itemElement || !submenuElement) {
      return;
    }

    const viewportPadding = 12;
    const submenuGap = 2;
    const itemRect = itemElement.getBoundingClientRect();
    const submenuRect = submenuElement.getBoundingClientRect();
    const viewport = getViewportBounds();

    const availableRight = viewport.right - viewportPadding - (itemRect.right + submenuGap);
    const availableLeft = (itemRect.left - submenuGap) - (viewport.left + viewportPadding);
    const fitsRight = availableRight >= submenuRect.width;
    const fitsLeft = availableLeft >= submenuRect.width;

    let openLeft = false;
    if (!fitsRight && fitsLeft) {
      openLeft = true;
    } else if (!fitsRight && !fitsLeft) {
      openLeft = availableLeft > availableRight;
    }

    const availableDown = viewport.bottom - viewportPadding - (itemRect.top - 5);
    const availableUp = (itemRect.bottom + 5) - (viewport.top + viewportPadding);
    const fitsDown = availableDown >= submenuRect.height;
    const fitsUp = availableUp >= submenuRect.height;

    let openUp = false;
    if (!fitsDown && fitsUp) {
      openUp = true;
    } else if (!fitsDown && !fitsUp) {
      openUp = availableUp > availableDown;
    }

    const maxWidth = Math.max(1, Math.floor(openLeft ? availableLeft : availableRight));
    const maxHeight = Math.max(1, Math.floor(openUp ? availableUp : availableDown));
    const minWidth = Math.max(1, Math.min(230, maxWidth));

    setPlacement((current) => {
      const next: SubmenuPlacement = {
        openLeft,
        openUp,
        maxWidth,
        maxHeight,
        minWidth,
      };

      if (
        current.openLeft === next.openLeft &&
        current.openUp === next.openUp &&
        current.maxWidth === next.maxWidth &&
        current.maxHeight === next.maxHeight &&
        current.minWidth === next.minWidth
      ) {
        return current;
      }

      return next;
    });
  }, [hasSubmenu]);

  useEffect(() => {
    if (!hasSubmenu) {
      return;
    }

    const handleViewportChange = () => {
      updateSubmenuPlacement();
    };

    window.addEventListener('resize', handleViewportChange);

    return () => {
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [hasSubmenu, updateSubmenuPlacement]);

  useEffect(() => {
    if (!hasSubmenu || !precomputeKey) {
      return;
    }

    const frameId = window.requestAnimationFrame(() => {
      updateSubmenuPlacement();
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [hasSubmenu, precomputeKey, updateSubmenuPlacement]);

  return (
    <li
      ref={itemRef}
      className={clsx(styles.menuItem, hasSubmenu && styles.hasSubmenu)}
      onMouseEnter={hasSubmenu ? updateSubmenuPlacement : undefined}
      onFocusCapture={hasSubmenu ? updateSubmenuPlacement : undefined}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (item.disabled || hasSubmenu) {
          return;
        }
        item.onSelect?.();
        onClose();
      }}
    >
      <button
        type="button"
        className={
          item.disabled
            ? `${styles.itemButton} ${styles.disabled}`
            : item.danger
              ? `${styles.itemButton} ${styles.danger}`
              : styles.itemButton
        }
        disabled={item.disabled}
      >
        <span className={styles.itemLabel}>{item.label}</span>
        {hasSubmenu ? <span className={styles.arrow}>{'>'}</span> : null}
      </button>

      {hasSubmenu ? (
        <div
          ref={submenuRef}
          className={clsx(
            styles.submenuWrap,
            placement.openLeft && styles.submenuLeft,
            placement.openUp && styles.submenuUp,
          )}
          style={{
            minWidth: `${placement.minWidth}px`,
            maxWidth: `${placement.maxWidth}px`,
            maxHeight: `${placement.maxHeight}px`,
          }}
        >
          <MenuList items={item.submenu ?? []} onClose={onClose} precomputeKey={precomputeKey} />
        </div>
      ) : null}
    </li>
  );
}

function MenuList({ items, onClose, precomputeKey }: MenuListProps) {
  return (
    <ul className={styles.menuList}>
      {items.map((item) => (
        <MenuItemNode key={item.id} item={item} onClose={onClose} precomputeKey={precomputeKey} />
      ))}
    </ul>
  );
}

export default function ContextMenu({ position, items, onClose }: ContextMenuProps) {
  const [layoutState, setLayoutState] = useState<LayoutState>({
    position: null,
    key: null,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemsSignature = useMemo(() => buildItemsSignature(items), [items]);
  const layoutKey = position ? `${position.x}:${position.y}:${itemsSignature}` : null;

  useLayoutEffect(() => {
    if (!position || !layoutKey || !menuRef.current) {
      return;
    }

    const viewportPadding = 12;
    const viewport = getViewportBounds();
    const availableWidth = Math.max(1, Math.floor(viewport.width - viewportPadding * 2));
    const availableHeight = Math.max(1, Math.floor(viewport.height - viewportPadding * 2));

    const rect = menuRef.current.getBoundingClientRect();
    const menuWidth = Math.min(rect.width, availableWidth);
    const menuHeight = Math.min(rect.height, availableHeight);

    const minX = viewport.left + viewportPadding;
    const maxX = viewport.right - viewportPadding - menuWidth;
    const minY = viewport.top + viewportPadding;
    const maxY = viewport.bottom - viewportPadding - menuHeight;
    const anchorX = position.x + CONTEXT_MENU_POINTER_OFFSET;
    const anchorY = position.y + CONTEXT_MENU_POINTER_OFFSET;

    let nextX = anchorX;
    if (nextX + menuWidth > viewport.right - viewportPadding) {
      nextX = anchorX - menuWidth;
    }

    let nextY = anchorY;
    if (nextY + menuHeight > viewport.bottom - viewportPadding) {
      nextY = anchorY - menuHeight;
    }

    const nextPosition = {
      x: clampValue(nextX, minX, maxX),
      y: clampValue(nextY, minY, maxY),
    };

    setLayoutState((current) => {
      if (
        current.key === layoutKey &&
        current.position?.x === nextPosition.x &&
        current.position?.y === nextPosition.y
      ) {
        return current;
      }

      return {
        key: layoutKey,
        position: nextPosition,
      };
    });
  }, [layoutKey, position]);

  useEffect(() => {
    if (!position) {
      return;
    }

    const handlePointerDown = () => onClose();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handlePointerDown);
    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [position, onClose]);

  if (!position) {
    return null;
  }

  const isMeasuredForCurrentOpen = layoutState.key === layoutKey && layoutState.position !== null;
  const displayedPosition =
    isMeasuredForCurrentOpen && layoutState.position
      ? layoutState.position
      : {
          x: position.x + CONTEXT_MENU_POINTER_OFFSET,
          y: position.y + CONTEXT_MENU_POINTER_OFFSET,
        };

  const viewportPadding = 12;
  const viewport = getViewportBounds();
  const maxWidth = Math.max(1, Math.floor(viewport.width - viewportPadding * 2));
  const maxHeight = Math.max(1, Math.floor(viewport.height - viewportPadding * 2));
  const minWidth = Math.max(1, Math.min(260, maxWidth));

  return (
    <div
      ref={menuRef}
      className={styles.contextMenu}
      style={{
        left: displayedPosition.x,
        top: displayedPosition.y,
        minWidth: `${minWidth}px`,
        maxWidth: `${maxWidth}px`,
        maxHeight: `${maxHeight}px`,
        visibility: isMeasuredForCurrentOpen ? 'visible' : 'hidden',
        pointerEvents: isMeasuredForCurrentOpen ? 'auto' : 'none',
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuList items={items} onClose={onClose} precomputeKey={layoutKey} />
    </div>
  );
}
