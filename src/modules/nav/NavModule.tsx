import { useDraggable } from '@dnd-kit/core';
import { createPortal } from 'react-dom';
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  beginNavCompactDrag,
  createNavCompactDraggableId,
  endNavCompactDrag,
  NAV_COMPACT_DRAG_MIME,
  NAV_COMPACT_DRAG_TEXT_MIME,
  type NavCompactDraggableData,
  serializeNavCompactDragPayload,
  serializeNavCompactDragTextPayload,
} from '../../app/domain/navCompactDrag';
import { MODULE_TYPES, type ModuleType } from '../../app/domain/moduleTypes';
import type { ModuleComponentProps } from '../types';
import NavEssentials, { type NavEssentialItem } from './NavEssentials';
import styles from './NavModule.module.css';

interface NavCompactEntry {
  instanceId: string;
  moduleType: ModuleType;
  title: string;
  shortLabel: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isModuleType(value: unknown): value is ModuleType {
  return MODULE_TYPES.includes(value as ModuleType);
}

function readCompactEntries(value: unknown): NavCompactEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const entries: NavCompactEntry[] = [];
  for (const item of value) {
    if (!isObject(item)) {
      continue;
    }

    if (
      typeof item.instanceId !== 'string'
      || !isModuleType(item.moduleType)
      || typeof item.title !== 'string'
      || typeof item.shortLabel !== 'string'
    ) {
      continue;
    }

    entries.push({
      instanceId: item.instanceId,
      moduleType: item.moduleType,
      title: item.title,
      shortLabel: item.shortLabel,
    });
  }

  return entries;
}

interface CompactNavItemProps {
  navInstanceId: string;
  entry: NavCompactEntry;
  active: boolean;
  navSide: 'left' | 'right';
  width: number;
  height: number;
  draggable: boolean;
  onActivate: (compactInstanceId: string) => void;
  onWidthDraftChange: (compactInstanceId: string, width: number | null) => void;
  onWidthCommit: (compactInstanceId: string, width: number) => void;
  onHeightCommit: (compactInstanceId: string, height: number) => void;
  setIndicatorRef: (compactInstanceId: string, node: HTMLDivElement | null) => void;
}

interface CompactPreviewOverlayProps {
  entry: NavCompactEntry;
  anchorRect: DOMRect;
  navViewportRect: DOMRect | null;
  width: number;
  onWidthCommit: (compactInstanceId: string, width: number) => void;
}

const COMPACT_INDICATOR_MIN_HEIGHT = 30;
const COMPACT_INDICATOR_DEFAULT_HEIGHT = 400;
const COMPACT_INDICATOR_MAX_HEIGHT = 1400;
const COMPACT_PREVIEW_INITIAL_WIDTH = 400;
const COMPACT_PREVIEW_MIN_WIDTH = 30;
const COMPACT_PREVIEW_MAX_WIDTH = 760;
const COMPACT_PREVIEW_GAP = 10;
const VIEWPORT_MARGIN = 12;
const MIN_VISIBLE_PREVIEW_WIDTH = 120;
const PREVIEW_HIDE_WIDTH = 50;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeStoredPreviewWidth(value: number): number {
  return clamp(Math.round(value), COMPACT_PREVIEW_MIN_WIDTH, COMPACT_PREVIEW_MAX_WIDTH);
}

function normalizeStoredCompactHeight(value: number): number {
  return clamp(Math.round(value), COMPACT_INDICATOR_MIN_HEIGHT, COMPACT_INDICATOR_MAX_HEIGHT);
}

function readCompactWidths(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const source = value as Record<string, unknown>;
  const widths: Record<string, number> = {};
  Object.entries(source).forEach(([instanceId, width]) => {
    if (typeof width !== 'number' || !Number.isFinite(width)) {
      return;
    }

    if (width < COMPACT_PREVIEW_MIN_WIDTH) {
      widths[instanceId] = COMPACT_PREVIEW_INITIAL_WIDTH;
      return;
    }

    widths[instanceId] = normalizeStoredPreviewWidth(width);
  });
  return widths;
}

function readCompactHeights(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const source = value as Record<string, unknown>;
  const heights: Record<string, number> = {};
  Object.entries(source).forEach(([instanceId, height]) => {
    if (typeof height !== 'number' || !Number.isFinite(height)) {
      return;
    }
    heights[instanceId] = normalizeStoredCompactHeight(height);
  });
  return heights;
}

function clampPreviewWidthToAvailableSpace(desiredWidth: number, maxAvailableWidth: number): number {
  const boundedMax = Math.max(
    COMPACT_PREVIEW_MIN_WIDTH,
    Math.min(COMPACT_PREVIEW_MAX_WIDTH, Math.floor(maxAvailableWidth)),
  );
  const boundedMin = Math.min(COMPACT_PREVIEW_MIN_WIDTH, boundedMax);
  return clamp(Math.round(desiredWidth), boundedMin, boundedMax);
}

interface CompactPreviewVerticalBounds {
  top: number;
  bottom: number;
}

function resolveNavSide(navViewportRect: DOMRect | null): 'left' | 'right' {
  if (!navViewportRect || typeof window === 'undefined') {
    return 'left';
  }

  const centerX = navViewportRect.left + navViewportRect.width / 2;
  return centerX <= window.innerWidth / 2 ? 'left' : 'right';
}

function resolvePreviewVerticalBounds(navViewportRect: DOMRect | null): CompactPreviewVerticalBounds {
  const viewportHeight = window.innerHeight;
  const viewportTop = VIEWPORT_MARGIN;
  const viewportBottom = viewportHeight - VIEWPORT_MARGIN;
  const navTop = navViewportRect ? Math.max(viewportTop, navViewportRect.top) : viewportTop;
  const navBottom = navViewportRect ? Math.min(viewportBottom, navViewportRect.bottom) : viewportBottom;
  const hasNavSpace = navBottom - navTop >= COMPACT_INDICATOR_MIN_HEIGHT;

  if (hasNavSpace) {
    return {
      top: navTop,
      bottom: navBottom,
    };
  }

  return {
    top: viewportTop,
    bottom: viewportBottom,
  };
}

interface CompactPreviewPlacement {
  left: number;
  top: number;
  width: number;
  height: number;
  opensLeft: boolean;
}

function resolvePreviewPlacement(
  anchorRect: DOMRect,
  navViewportRect: DOMRect | null,
  desiredWidth: number,
): CompactPreviewPlacement {
  const viewportWidth = window.innerWidth;
  const verticalBounds = resolvePreviewVerticalBounds(navViewportRect);
  const availableHeight = Math.max(COMPACT_INDICATOR_MIN_HEIGHT, verticalBounds.bottom - verticalBounds.top);
  const preferredHeight = Math.max(COMPACT_INDICATOR_MIN_HEIGHT, Math.round(anchorRect.height));
  const minimumHeight = Math.min(COMPACT_INDICATOR_MIN_HEIGHT, availableHeight);
  const previewHeight = clamp(preferredHeight, minimumHeight, availableHeight);

  const rightAnchor = anchorRect.right + COMPACT_PREVIEW_GAP;
  const leftAnchor = anchorRect.left - COMPACT_PREVIEW_GAP;

  const availableRight = viewportWidth - rightAnchor - VIEWPORT_MARGIN;
  const availableLeft = leftAnchor - VIEWPORT_MARGIN;
  const canOpenRight = availableRight >= MIN_VISIBLE_PREVIEW_WIDTH;
  const canOpenLeft = availableLeft >= MIN_VISIBLE_PREVIEW_WIDTH;
  const shouldOpenLeft = (!canOpenRight && canOpenLeft)
    || (canOpenLeft && availableLeft > availableRight && availableRight < desiredWidth);

  if (shouldOpenLeft) {
    const width = clampPreviewWidthToAvailableSpace(desiredWidth, availableLeft);
    const left = clamp(leftAnchor - width, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
    return {
      left,
      top: clamp(anchorRect.top, verticalBounds.top, verticalBounds.bottom - previewHeight),
      width,
      height: previewHeight,
      opensLeft: true,
    };
  }

  const width = clampPreviewWidthToAvailableSpace(desiredWidth, availableRight);
  const left = clamp(rightAnchor, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
  return {
    left,
    top: clamp(anchorRect.top, verticalBounds.top, verticalBounds.bottom - previewHeight),
    width,
    height: previewHeight,
    opensLeft: false,
  };
}

function CompactNavIndicator({
  navInstanceId,
  entry,
  active,
  navSide,
  width,
  height,
  draggable,
  onActivate,
  onWidthDraftChange,
  onWidthCommit,
  onHeightCommit,
  setIndicatorRef,
}: CompactNavItemProps) {
  const dragData: NavCompactDraggableData = {
    kind: 'nav-compact',
    navInstanceId,
    compactInstanceId: entry.instanceId,
    title: entry.title,
    shortLabel: entry.shortLabel,
  };

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: createNavCompactDraggableId(navInstanceId, entry.instanceId),
    data: dragData,
    disabled: !draggable,
  });

  const [draftHeight, setDraftHeight] = useState<number | null>(null);
  const resizeSessionRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const widthResizeSessionRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const indicatorNodeRef = useRef<HTMLDivElement | null>(null);
  const indicatorWidth = draftWidth ?? width;
  const indicatorHeight = draftHeight ?? height;
  const showCompactWidthHandle = indicatorWidth <= PREVIEW_HIDE_WIDTH;
  const widthHandleOnLeft = navSide === 'right';

  const setRefs = useCallback((node: HTMLDivElement | null) => {
    indicatorNodeRef.current = node;
    setNodeRef(node);
    setIndicatorRef(entry.instanceId, node);
  }, [entry.instanceId, setIndicatorRef, setNodeRef]);

  const handleNativeDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!draggable) {
      return;
    }

    const payload = {
      navInstanceId,
      compactInstanceId: entry.instanceId,
    };

    beginNavCompactDrag(payload);
    event.dataTransfer.effectAllowed = 'move';
    const serializedPayload = serializeNavCompactDragPayload(payload);
    event.dataTransfer.setData(NAV_COMPACT_DRAG_MIME, serializedPayload);
    event.dataTransfer.setData(NAV_COMPACT_DRAG_TEXT_MIME, serializedPayload);
    event.dataTransfer.setData('text/plain', serializeNavCompactDragTextPayload(payload));
  };

  const handleNativeDragEnd = () => {
    endNavCompactDrag();
  };

  const beginHeightResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    resizeSessionRef.current = {
      startY: event.clientY,
      startHeight: indicatorHeight,
    };
    setDraftHeight(indicatorHeight);
  };

  const beginWidthResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    widthResizeSessionRef.current = {
      startX: event.clientX,
      startWidth: indicatorWidth,
    };
    setDraftWidth(indicatorWidth);
    onWidthDraftChange(entry.instanceId, indicatorWidth);
  };

  useEffect(() => {
    if (!resizeSessionRef.current) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const session = resizeSessionRef.current;
      if (!session) {
        return;
      }

      const rawHeight = session.startHeight + (event.clientY - session.startY);
      const nextHeight = normalizeStoredCompactHeight(rawHeight);
      setDraftHeight(nextHeight);
      if (indicatorNodeRef.current) {
        setIndicatorRef(entry.instanceId, indicatorNodeRef.current);
      }
    };

    const finishResize = () => {
      const session = resizeSessionRef.current;
      if (!session) {
        return;
      }

      const finalHeight = normalizeStoredCompactHeight(draftHeight ?? session.startHeight);
      resizeSessionRef.current = null;
      setDraftHeight(null);
      onHeightCommit(entry.instanceId, finalHeight);
      if (indicatorNodeRef.current) {
        setIndicatorRef(entry.instanceId, indicatorNodeRef.current);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };
  }, [draftHeight, entry.instanceId, onHeightCommit, setIndicatorRef]);

  useEffect(() => {
    if (!widthResizeSessionRef.current) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const session = widthResizeSessionRef.current;
      if (!session) {
        return;
      }

      const pointerDelta = event.clientX - session.startX;
      const rawWidth = widthHandleOnLeft
        ? session.startWidth - pointerDelta
        : session.startWidth + pointerDelta;
      const nodeRect = indicatorNodeRef.current?.getBoundingClientRect();
      const available = nodeRect
        ? Math.max(
            nodeRect.left - COMPACT_PREVIEW_GAP - VIEWPORT_MARGIN,
            window.innerWidth - (nodeRect.right + COMPACT_PREVIEW_GAP) - VIEWPORT_MARGIN,
          )
        : window.innerWidth - VIEWPORT_MARGIN * 2;
      const nextWidth = clampPreviewWidthToAvailableSpace(rawWidth, available);
      setDraftWidth(nextWidth);
      onWidthDraftChange(entry.instanceId, nextWidth);
    };

    const finishResize = () => {
      const session = widthResizeSessionRef.current;
      if (!session) {
        return;
      }

      const nodeRect = indicatorNodeRef.current?.getBoundingClientRect();
      const available = nodeRect
        ? Math.max(
            nodeRect.left - COMPACT_PREVIEW_GAP - VIEWPORT_MARGIN,
            window.innerWidth - (nodeRect.right + COMPACT_PREVIEW_GAP) - VIEWPORT_MARGIN,
          )
        : window.innerWidth - VIEWPORT_MARGIN * 2;
      const finalWidth = clampPreviewWidthToAvailableSpace(draftWidth ?? session.startWidth, available);
      widthResizeSessionRef.current = null;
      setDraftWidth(null);
      onWidthDraftChange(entry.instanceId, null);
      onWidthCommit(entry.instanceId, finalWidth);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };
  }, [draftWidth, entry.instanceId, onWidthCommit, onWidthDraftChange, widthHandleOnLeft]);

  return (
    <div
      ref={setRefs}
      className={`${styles.compactItem} ${active ? styles.compactItemActive : ''} ${isDragging ? styles.compactItemDragging : ''}`.trim()}
      title={draggable ? `Arraste para fora do Nav: ${entry.title} (${entry.moduleType})` : `${entry.title} (${entry.moduleType})`}
      aria-label={entry.title}
      data-nav-compact-drag="true"
      draggable={draggable}
      onDragStart={handleNativeDragStart}
      onDragEnd={handleNativeDragEnd}
      onClick={() => onActivate(entry.instanceId)}
      style={{
        minHeight: `${COMPACT_INDICATOR_MIN_HEIGHT}px`,
        height: `${indicatorHeight}px`,
      }}
      {...attributes}
      {...listeners}
    >
      <span className={styles.compactItemLabel}>{entry.shortLabel}</span>
      {showCompactWidthHandle ? (
        <button
          type="button"
          className={`${styles.compactItemResizeHandleX} ${widthHandleOnLeft ? styles.compactItemResizeHandleXLeft : styles.compactItemResizeHandleXRight}`.trim()}
          aria-label={`Redimensionar largura de ${entry.title}`}
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          onPointerDown={beginWidthResize}
          onClick={(event) => event.stopPropagation()}
        >
          <span className={styles.compactItemResizeGripX} />
        </button>
      ) : null}
      <button
        type="button"
        className={styles.compactItemResizeHandle}
        aria-label={`Redimensionar altura de ${entry.title}`}
        onPointerDown={beginHeightResize}
      >
        <span className={styles.compactItemResizeGrip} />
      </button>
    </div>
  );
}

function CompactPreviewOverlay({
  entry,
  anchorRect,
  navViewportRect,
  width,
  onWidthCommit,
}: CompactPreviewOverlayProps) {
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const widthResizeSessionRef = useRef<{
    startX: number;
    startWidth: number;
    opensLeft: boolean;
  } | null>(null);

  const targetWidth = draftWidth ?? width;
  const placement = useMemo(
    () => resolvePreviewPlacement(anchorRect, navViewportRect, targetWidth),
    [anchorRect, navViewportRect, targetWidth],
  );
  const hidePreview = placement.width <= PREVIEW_HIDE_WIDTH;
  const previewWidthHandleOnLeft = placement.opensLeft;

  const beginWidthResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    widthResizeSessionRef.current = {
      startX: event.clientX,
      startWidth: placement.width,
      opensLeft: placement.opensLeft,
    };
    setDraftWidth(placement.width);
  };

  useEffect(() => {
    if (!widthResizeSessionRef.current) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const session = widthResizeSessionRef.current;
      if (!session) {
        return;
      }

      const pointerDelta = event.clientX - session.startX;
      const rawWidth = session.opensLeft
        ? session.startWidth - pointerDelta
        : session.startWidth + pointerDelta;

      const available = session.opensLeft
        ? anchorRect.left - COMPACT_PREVIEW_GAP - VIEWPORT_MARGIN
        : window.innerWidth - (anchorRect.right + COMPACT_PREVIEW_GAP) - VIEWPORT_MARGIN;
      const nextWidth = clampPreviewWidthToAvailableSpace(rawWidth, available);
      setDraftWidth(nextWidth);
    };

    const finishResize = () => {
      const session = widthResizeSessionRef.current;
      if (!session) {
        return;
      }

      const available = session.opensLeft
        ? anchorRect.left - COMPACT_PREVIEW_GAP - VIEWPORT_MARGIN
        : window.innerWidth - (anchorRect.right + COMPACT_PREVIEW_GAP) - VIEWPORT_MARGIN;
      const finalWidth = clampPreviewWidthToAvailableSpace(draftWidth ?? session.startWidth, available);

      widthResizeSessionRef.current = null;
      setDraftWidth(null);
      onWidthCommit(entry.instanceId, finalWidth);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };
  }, [anchorRect.left, anchorRect.right, draftWidth, entry.instanceId, onWidthCommit]);

  return createPortal(
    <div
      className={`${styles.compactPreviewPanel} ${hidePreview ? styles.compactPreviewHidden : ''}`.trim()}
      style={{
        left: `${placement.left}px`,
        top: `${placement.top}px`,
        width: `${placement.width}px`,
        height: `${placement.height}px`,
      }}
      aria-label={`Preview ${entry.title}`}
      aria-hidden={hidePreview}
    >
      <div className={styles.compactPreviewHeader}>{entry.title}</div>
      <div className={styles.compactPreviewBody}>
        <span>{`Modulo ${entry.moduleType} compactado no Nav`}</span>
      </div>
      <button
        type="button"
        className={`${styles.compactPreviewResizeHandle} ${previewWidthHandleOnLeft ? styles.compactPreviewResizeHandleLeft : styles.compactPreviewResizeHandleRight}`.trim()}
        aria-label={`Redimensionar ${entry.title}`}
        onPointerDown={beginWidthResize}
      >
        <span className={styles.compactPreviewResizeGrip} />
      </button>
    </div>,
    document.body,
  );
}

export function NavModule({ instance, mode, onConfigChange }: ModuleComponentProps) {
  const essentials = useMemo<NavEssentialItem[]>(() => [], []);
  const compactEntries = useMemo(
    () => readCompactEntries(instance.config.compactModules),
    [instance.config.compactModules],
  );
  const compactWidths = useMemo(
    () => readCompactWidths(instance.config.compactWidths),
    [instance.config.compactWidths],
  );
  const compactHeights = useMemo(
    () => readCompactHeights(instance.config.compactHeights),
    [instance.config.compactHeights],
  );
  const compactDraggable = mode === 'dock';
  const navListRef = useRef<HTMLElement | null>(null);
  const indicatorRefs = useRef(new Map<string, HTMLDivElement>());
  const [anchorRectMap, setAnchorRectMap] = useState<Record<string, DOMRect>>({});
  const [navViewportRect, setNavViewportRect] = useState<DOMRect | null>(null);
  const [compactWidthDrafts, setCompactWidthDrafts] = useState<Record<string, number>>({});
  const navSide = useMemo(() => resolveNavSide(navViewportRect), [navViewportRect]);

  const configActiveCompactId = typeof instance.config.compactActiveId === 'string'
    ? instance.config.compactActiveId
    : null;

  const activeCompactId = useMemo(() => {
    if (configActiveCompactId && compactEntries.some((entry) => entry.instanceId === configActiveCompactId)) {
      return configActiveCompactId;
    }
    return compactEntries[0]?.instanceId ?? null;
  }, [compactEntries, configActiveCompactId]);

  const refreshAnchors = useCallback(() => {
    const nextRectMap: Record<string, DOMRect> = {};
    compactEntries.forEach((entry) => {
      const indicator = indicatorRefs.current.get(entry.instanceId);
      if (indicator) {
        nextRectMap[entry.instanceId] = indicator.getBoundingClientRect();
      }
    });
    setAnchorRectMap(nextRectMap);
    setNavViewportRect(navListRef.current ? navListRef.current.getBoundingClientRect() : null);
  }, [compactEntries]);

  const setIndicatorRef = useCallback((compactInstanceId: string, node: HTMLDivElement | null) => {
    if (node) {
      indicatorRefs.current.set(compactInstanceId, node);
    } else {
      indicatorRefs.current.delete(compactInstanceId);
    }
    refreshAnchors();
  }, [refreshAnchors]);

  const handleCompactWidthCommit = (compactInstanceId: string, width: number) => {
    onConfigChange({
      compactWidths: {
        ...compactWidths,
        [compactInstanceId]: normalizeStoredPreviewWidth(width),
      },
      compactActiveId: compactInstanceId,
    });
  };

  const handleCompactWidthDraftChange = useCallback((compactInstanceId: string, width: number | null) => {
    setCompactWidthDrafts((current) => {
      if (width === null) {
        if (!(compactInstanceId in current)) {
          return current;
        }

        const next = { ...current };
        delete next[compactInstanceId];
        return next;
      }

      const normalizedWidth = normalizeStoredPreviewWidth(width);
      if (current[compactInstanceId] === normalizedWidth) {
        return current;
      }

      return {
        ...current,
        [compactInstanceId]: normalizedWidth,
      };
    });
  }, []);

  const handleCompactHeightCommit = (compactInstanceId: string, height: number) => {
    onConfigChange({
      compactHeights: {
        ...compactHeights,
        [compactInstanceId]: normalizeStoredCompactHeight(height),
      },
    });
  };

  const handleActivateCompact = (compactInstanceId: string) => {
    onConfigChange({ compactActiveId: compactInstanceId });
  };

  useEffect(() => {
    if (activeCompactId !== configActiveCompactId) {
      onConfigChange({ compactActiveId: activeCompactId });
    }
  }, [activeCompactId, configActiveCompactId, onConfigChange]);

  useEffect(() => {
    const handlePositionRefresh = () => {
      refreshAnchors();
    };

    const navList = navListRef.current;
    window.addEventListener('resize', handlePositionRefresh);
    window.addEventListener('scroll', handlePositionRefresh, true);
    navList?.addEventListener('scroll', handlePositionRefresh, { passive: true });

    return () => {
      window.removeEventListener('resize', handlePositionRefresh);
      window.removeEventListener('scroll', handlePositionRefresh, true);
      navList?.removeEventListener('scroll', handlePositionRefresh);
    };
  }, [refreshAnchors]);

  return (
    <div className={styles.navModule}>
      <nav className={styles.navList} ref={navListRef}>
        <NavEssentials items={essentials} />

        {compactEntries.length > 0 ? <div className={styles.compactDivider} aria-hidden /> : null}

        {compactEntries.map((entry) => (
          <CompactNavIndicator
            key={entry.instanceId}
            navInstanceId={instance.id}
            entry={entry}
            active={entry.instanceId === activeCompactId}
            navSide={navSide}
            width={compactWidthDrafts[entry.instanceId] ?? compactWidths[entry.instanceId] ?? COMPACT_PREVIEW_INITIAL_WIDTH}
            height={compactHeights[entry.instanceId] ?? COMPACT_INDICATOR_DEFAULT_HEIGHT}
            draggable={compactDraggable}
            onActivate={handleActivateCompact}
            onWidthDraftChange={handleCompactWidthDraftChange}
            onWidthCommit={handleCompactWidthCommit}
            onHeightCommit={handleCompactHeightCommit}
            setIndicatorRef={setIndicatorRef}
          />
        ))}
      </nav>

      {mode === 'dock'
        ? compactEntries.map((entry) => {
            const anchorRect = anchorRectMap[entry.instanceId];
            if (!anchorRect) {
              return null;
            }

            return (
              <CompactPreviewOverlay
                key={`preview-${entry.instanceId}`}
                entry={entry}
                anchorRect={anchorRect}
                navViewportRect={navViewportRect}
                width={compactWidthDrafts[entry.instanceId] ?? compactWidths[entry.instanceId] ?? COMPACT_PREVIEW_INITIAL_WIDTH}
                onWidthCommit={handleCompactWidthCommit}
              />
            );
          })
        : null}
    </div>
  );
}
