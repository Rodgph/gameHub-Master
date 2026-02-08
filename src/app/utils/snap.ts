export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportBounds {
  width: number;
  height: number;
}

export const GRID_SIZE = 10;
export const SNAP_THRESHOLD = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart) > 0;
}

export function snapToGrid(value: number, grid = GRID_SIZE): number {
  return Math.round(value / grid) * grid;
}

export function clampRectToViewport(rect: Rect, viewport: ViewportBounds): Rect {
  const width = Math.min(rect.width, viewport.width);
  const height = Math.min(rect.height, viewport.height);
  const maxX = Math.max(0, viewport.width - width);
  const maxY = Math.max(0, viewport.height - height);

  return {
    x: clamp(rect.x, 0, maxX),
    y: clamp(rect.y, 0, maxY),
    width,
    height,
  };
}

export function snapWidgetRect(rect: Rect, viewport: ViewportBounds, siblings: Rect[]): Rect {
  let next: Rect = {
    x: snapToGrid(rect.x),
    y: snapToGrid(rect.y),
    width: snapToGrid(rect.width),
    height: snapToGrid(rect.height),
  };

  if (Math.abs(next.x) <= SNAP_THRESHOLD) {
    next.x = 0;
  }
  if (Math.abs(next.y) <= SNAP_THRESHOLD) {
    next.y = 0;
  }

  if (Math.abs(viewport.width - (next.x + next.width)) <= SNAP_THRESHOLD) {
    next.x = viewport.width - next.width;
  }
  if (Math.abs(viewport.height - (next.y + next.height)) <= SNAP_THRESHOLD) {
    next.y = viewport.height - next.height;
  }

  for (const sibling of siblings) {
    const verticalOverlap = overlaps(next.y, next.y + next.height, sibling.y, sibling.y + sibling.height);
    if (verticalOverlap) {
      if (Math.abs(next.x - (sibling.x + sibling.width)) <= SNAP_THRESHOLD) {
        next.x = sibling.x + sibling.width;
      }
      if (Math.abs(next.x + next.width - sibling.x) <= SNAP_THRESHOLD) {
        next.x = sibling.x - next.width;
      }
    }

    const horizontalOverlap = overlaps(next.x, next.x + next.width, sibling.x, sibling.x + sibling.width);
    if (horizontalOverlap) {
      if (Math.abs(next.y - (sibling.y + sibling.height)) <= SNAP_THRESHOLD) {
        next.y = sibling.y + sibling.height;
      }
      if (Math.abs(next.y + next.height - sibling.y) <= SNAP_THRESHOLD) {
        next.y = sibling.y - next.height;
      }
    }
  }

  next = {
    x: snapToGrid(next.x),
    y: snapToGrid(next.y),
    width: Math.max(snapToGrid(next.width), GRID_SIZE * 4),
    height: Math.max(snapToGrid(next.height), GRID_SIZE * 4),
  };

  return clampRectToViewport(next, viewport);
}
