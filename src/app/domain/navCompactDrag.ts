export const NAV_COMPACT_DRAG_MIME = 'application/x-gamehub-nav-compact';
export const NAV_COMPACT_DRAG_TEXT_MIME = 'text/x-gamehub-nav-compact';
export const NAV_COMPACT_DRAG_TEXT_PREFIX = 'gamehub-nav-compact:';

export interface NavCompactDragPayload {
  navInstanceId: string;
  compactInstanceId: string;
}

export interface NavCompactDraggableData extends NavCompactDragPayload {
  kind: 'nav-compact';
  title: string;
  shortLabel: string;
}

let activeNavCompactDragPayload: NavCompactDragPayload | null = null;

const NAV_COMPACT_DND_PREFIX = 'nav-compact:';

function clonePayload(payload: NavCompactDragPayload): NavCompactDragPayload {
  return {
    navInstanceId: payload.navInstanceId,
    compactInstanceId: payload.compactInstanceId,
  };
}

export function beginNavCompactDrag(payload: NavCompactDragPayload): void {
  activeNavCompactDragPayload = clonePayload(payload);
}

export function endNavCompactDrag(): void {
  activeNavCompactDragPayload = null;
}

export function getActiveNavCompactDragPayload(): NavCompactDragPayload | null {
  return activeNavCompactDragPayload ? clonePayload(activeNavCompactDragPayload) : null;
}

export function serializeNavCompactDragPayload(payload: NavCompactDragPayload): string {
  return JSON.stringify(payload);
}

export function serializeNavCompactDragTextPayload(payload: NavCompactDragPayload): string {
  return `${NAV_COMPACT_DRAG_TEXT_PREFIX}${serializeNavCompactDragPayload(payload)}`;
}

export function parseNavCompactDragPayload(value: string): NavCompactDragPayload | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (
      typeof parsed === 'object'
      && parsed !== null
      && typeof (parsed as Record<string, unknown>).navInstanceId === 'string'
      && typeof (parsed as Record<string, unknown>).compactInstanceId === 'string'
    ) {
      return {
        navInstanceId: (parsed as Record<string, string>).navInstanceId,
        compactInstanceId: (parsed as Record<string, string>).compactInstanceId,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function parseNavCompactDragTextPayload(value: string): NavCompactDragPayload | null {
  if (!value.startsWith(NAV_COMPACT_DRAG_TEXT_PREFIX)) {
    return null;
  }

  return parseNavCompactDragPayload(value.slice(NAV_COMPACT_DRAG_TEXT_PREFIX.length));
}

export function hasNavCompactDragType(transfer: DataTransfer): boolean {
  const types = Array.from(transfer.types);
  if (types.length === 0) {
    return getActiveNavCompactDragPayload() !== null;
  }

  return (
    types.includes(NAV_COMPACT_DRAG_MIME)
    || types.includes(NAV_COMPACT_DRAG_TEXT_MIME)
    || types.includes('text/plain')
  );
}

export function readNavCompactDragPayload(transfer: DataTransfer): NavCompactDragPayload | null {
  const fromCustomMime = parseNavCompactDragPayload(transfer.getData(NAV_COMPACT_DRAG_MIME));
  if (fromCustomMime) {
    return fromCustomMime;
  }

  const fromTextMime = parseNavCompactDragPayload(transfer.getData(NAV_COMPACT_DRAG_TEXT_MIME));
  if (fromTextMime) {
    return fromTextMime;
  }

  const fromTextPlain = parseNavCompactDragTextPayload(transfer.getData('text/plain'));
  if (fromTextPlain) {
    return fromTextPlain;
  }

  return getActiveNavCompactDragPayload();
}

export function createNavCompactDraggableId(navInstanceId: string, compactInstanceId: string): string {
  return `${NAV_COMPACT_DND_PREFIX}${navInstanceId}:${compactInstanceId}`;
}

export function isNavCompactDraggableData(value: unknown): value is NavCompactDraggableData {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind === 'nav-compact'
    && typeof candidate.navInstanceId === 'string'
    && typeof candidate.compactInstanceId === 'string'
    && typeof candidate.title === 'string'
    && typeof candidate.shortLabel === 'string'
  );
}
