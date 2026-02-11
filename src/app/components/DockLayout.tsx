import clsx from 'clsx';
import { createPortal } from 'react-dom';
import {
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type DragEvent as ReactDragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  endNavCompactDrag,
  getActiveNavCompactDragPayload,
  readNavCompactDragPayload,
  type NavCompactDragPayload,
} from '../domain/navCompactDrag';
import { getModuleTypeDefinition, type ModuleType } from '../domain/moduleTypes';
import {
  type DockHint,
  type LayoutNode,
  type LayoutSplitNode,
  type SplitDirection,
  areLayoutNodesEqual,
  cleanupLayoutTree,
  findLeafById,
  findSplitById,
  insertModuleIntoLayout,
  removeModuleFromLayout,
  setLeafModule,
  splitLeafWithModule,
  syncLayoutTreeWithModules,
  updateSplitRatio,
} from '../domain/layoutTree';
import type { ModuleInstance } from '../domain/workspace';
import ModuleFrame from './ModuleFrame';
import ModuleRenderer from './ModuleRenderer';
import styles from './DockLayout.module.css';

const EMPTY_LEAF_MIN_WIDTH = 180;
const EMPTY_LEAF_MIN_HEIGHT = 140;
const SPLIT_RESIZE_GUTTER = 10;
const DRAG_OVERLAY_OFFSET = 14;

interface DockLayoutProps {
  instances: ModuleInstance[];
  layoutTree: LayoutNode | null;
  dockRef: MutableRefObject<HTMLDivElement | null>;
  onDockLayoutChange: (nextLayout: LayoutNode) => void;
  onDockInstanceIntoNav: (activeInstanceId: string, navInstanceId: string) => void;
  onRestoreModuleFromNav: (navInstanceId: string, compactInstanceId: string) => void;
  onConvertDockToWidget: (instanceId: string, point: { x: number; y: number }) => void;
  onContextMenu: (event: MouseEvent, instanceId?: string) => void;
  onConfigChange: (instanceId: string, patch: Record<string, unknown>) => void;
}

interface DragState {
  moduleId: string;
  originLeafId: string;
  pointerX: number;
  pointerY: number;
  targetLeafId: string | null;
  dockHint: DockHint | null;
}

interface LeafHit {
  leafId: string;
  rect: DOMRect;
}

interface SplitResizeState {
  splitId: string;
  direction: SplitDirection;
  startPointer: number;
  startRatio: number;
  splitSize: number;
  minRatio: number;
  maxRatio: number;
}

interface CompactDragState {
  payload: NavCompactDragPayload;
  pointerX: number;
  pointerY: number;
  targetLeafId: string | null;
  dockHint: DockHint | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isPointInsideRect(point: { x: number; y: number }, rect: DOMRect): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

function detectDockHint(
  rect: DOMRect,
  x: number,
  y: number,
  occupied: boolean,
  forceCenter = false,
): DockHint {
  if (!occupied || forceCenter) {
    return 'center';
  }

  const xRatio = (x - rect.left) / Math.max(rect.width, 1);
  const yRatio = (y - rect.top) / Math.max(rect.height, 1);

  if (yRatio <= 0.25) {
    return 'top';
  }
  if (yRatio >= 0.75) {
    return 'bottom';
  }
  if (xRatio <= 0.25) {
    return 'left';
  }
  if (xRatio >= 0.75) {
    return 'right';
  }
  return 'right';
}

function classNameForDockType(type: ModuleType): string {
  if (type === 'chat') {
    return styles.chatCard;
  }
  if (type === 'music') {
    return styles.musicCard;
  }
  if (type === 'nav') {
    return styles.navCard;
  }
  if (type === 'livestream') {
    return styles.liveCard;
  }
  if (type === 'videos') {
    return styles.pipCard;
  }
  if (type === 'favorite') {
    return styles.favoriteCard;
  }
  if (type === 'controls') {
    return styles.controlsCard;
  }
  return styles.panelCard;
}

function dockHintOverlayClassName(hint: DockHint): string {
  if (hint === 'left') {
    return styles.layoutDockOverlayLeft;
  }
  if (hint === 'right') {
    return styles.layoutDockOverlayRight;
  }
  if (hint === 'top') {
    return styles.layoutDockOverlayTop;
  }
  if (hint === 'bottom') {
    return styles.layoutDockOverlayBottom;
  }
  return styles.layoutDockOverlayCenter;
}

function getLeafMinSize(
  moduleId: string | null,
  axis: 'width' | 'height',
  instanceById: Map<string, ModuleInstance>,
): number {
  if (!moduleId) {
    return axis === 'width' ? EMPTY_LEAF_MIN_WIDTH : EMPTY_LEAF_MIN_HEIGHT;
  }

  const instance = instanceById.get(moduleId);
  if (!instance) {
    return axis === 'width' ? EMPTY_LEAF_MIN_WIDTH : EMPTY_LEAF_MIN_HEIGHT;
  }

  if (instance.type === 'nav') {
    return 50;
  }

  if (instance.type === 'controls') {
    if (axis === 'width') {
      return 30;
    }
  }

  const definition = getModuleTypeDefinition(instance.type);
  if (axis === 'width') {
    return definition.dockMinWidth ?? definition.widgetMinWidth;
  }

  return definition.dockMinHeight ?? 240;
}

function getNodeMinSize(
  node: LayoutNode,
  axis: 'width' | 'height',
  instanceById: Map<string, ModuleInstance>,
): number {
  if (node.type === 'leaf') {
    return getLeafMinSize(node.moduleId, axis, instanceById);
  }

  if (node.direction === 'row') {
    if (axis === 'width') {
      return (
        getNodeMinSize(node.a, axis, instanceById)
        + SPLIT_RESIZE_GUTTER
        + getNodeMinSize(node.b, axis, instanceById)
      );
    }

    return Math.max(getNodeMinSize(node.a, axis, instanceById), getNodeMinSize(node.b, axis, instanceById));
  }

  if (axis === 'height') {
    return (
      getNodeMinSize(node.a, axis, instanceById)
      + SPLIT_RESIZE_GUTTER
      + getNodeMinSize(node.b, axis, instanceById)
    );
  }

  return Math.max(getNodeMinSize(node.a, axis, instanceById), getNodeMinSize(node.b, axis, instanceById));
}

function resolveSplitRatioBounds(
  splitNode: LayoutSplitNode,
  splitSize: number,
  instanceById: Map<string, ModuleInstance>,
): { minRatio: number; maxRatio: number } {
  const axis: 'width' | 'height' = splitNode.direction === 'row' ? 'width' : 'height';
  const minA = getNodeMinSize(splitNode.a, axis, instanceById);
  const minB = getNodeMinSize(splitNode.b, axis, instanceById);
  const guard = SPLIT_RESIZE_GUTTER / Math.max(splitSize, 1);
  let minRatio = clamp(minA / Math.max(splitSize, 1), 0.05, 0.95);
  let maxRatio = clamp(1 - minB / Math.max(splitSize, 1), 0.05, 0.95);

  minRatio = clamp(minRatio + guard, 0.05, 0.95);
  maxRatio = clamp(maxRatio - guard, 0.05, 0.95);

  if (minRatio > maxRatio) {
    // Quando a área disponível é menor que o mínimo combinado, travamos no melhor compromisso
    // proporcional entre os dois lados, em vez de manter um ratio extremo anterior.
    const denominator = Math.max(minA + minB, 1);
    const locked = clamp(minA / denominator, 0.05, 0.95);
    return {
      minRatio: locked,
      maxRatio: locked,
    };
  }

  return {
    minRatio,
    maxRatio,
  };
}

function resolveNodeModuleIds(node: LayoutNode): string[] {
  if (node.type === 'leaf') {
    return node.moduleId ? [node.moduleId] : [];
  }

  return [
    ...resolveNodeModuleIds(node.a),
    ...resolveNodeModuleIds(node.b),
  ];
}

function resolveFixedBranchSize(
  node: LayoutNode,
  direction: SplitDirection,
  instanceById: Map<string, ModuleInstance>,
): number | null {
  const moduleIds = resolveNodeModuleIds(node);
  if (moduleIds.length !== 1) {
    return null;
  }

  const instance = instanceById.get(moduleIds[0]);
  if (!instance) {
    return null;
  }

  if (instance.type === 'nav') {
    return 50;
  }

  if (instance.type === 'controls' && direction === 'row') {
    return 30;
  }

  return null;
}

interface BranchLayoutPresentation {
  className: string | null;
  style: CSSProperties | undefined;
}

function resolveBranchLayoutPresentation(
  direction: SplitDirection,
  branchFixedSize: number | null,
  siblingFixedSize: number | null,
  grow: number,
): BranchLayoutPresentation {
  if (branchFixedSize !== null) {
    return {
      className: direction === 'row'
        ? styles.layoutBranchFixedRailX
        : styles.layoutBranchFixedRailY,
      style: direction === 'row'
        ? {
          flexBasis: `${branchFixedSize}px`,
          minWidth: `${branchFixedSize}px`,
          maxWidth: `${branchFixedSize}px`,
        }
        : {
          flexBasis: `${branchFixedSize}px`,
          minHeight: `${branchFixedSize}px`,
          maxHeight: `${branchFixedSize}px`,
        },
    };
  }

  if (siblingFixedSize !== null) {
    return {
      className: direction === 'row'
        ? styles.layoutBranchFillX
        : styles.layoutBranchFillY,
      style: undefined,
    };
  }

  return {
    className: null,
    style: {
      flexBasis: 0,
      flexGrow: grow,
    },
  };
}

export default function DockLayout({
  instances,
  layoutTree,
  dockRef,
  onDockLayoutChange,
  onDockInstanceIntoNav,
  onRestoreModuleFromNav,
  onConvertDockToWidget,
  onContextMenu,
  onConfigChange,
}: DockLayoutProps) {
  const moduleIds = useMemo(() => instances.map((instance) => instance.id), [instances]);
  const syncedLayoutFromProps = useMemo(
    () => syncLayoutTreeWithModules(layoutTree, moduleIds),
    [layoutTree, moduleIds],
  );
  const instanceById = useMemo(
    () => new Map(instances.map((instance) => [instance.id, instance])),
    [instances],
  );

  const [layoutTreeState, setLayoutTreeState] = useState<LayoutNode>(syncedLayoutFromProps);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [compactDragState, setCompactDragState] = useState<CompactDragState | null>(null);
  const [resizingSplitId, setResizingSplitId] = useState<string | null>(null);
  const [resizeDirection, setResizeDirection] = useState<SplitDirection | null>(null);

  const layoutTreeRef = useRef<LayoutNode>(layoutTreeState);
  const dragStateRef = useRef<DragState | null>(null);
  const instanceByIdRef = useRef<Map<string, ModuleInstance>>(instanceById);
  const splitResizeRef = useRef<SplitResizeState | null>(null);
  const leafNodeMapRef = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    instanceByIdRef.current = instanceById;
  }, [instanceById]);

  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  useEffect(() => {
    layoutTreeRef.current = layoutTreeState;
  }, [layoutTreeState]);

  useEffect(() => {
    if (!dragStateRef.current && !splitResizeRef.current) {
      layoutTreeRef.current = syncedLayoutFromProps;
    }
  }, [syncedLayoutFromProps]);

  useEffect(() => {
    if (!areLayoutNodesEqual(layoutTree, syncedLayoutFromProps)) {
      onDockLayoutChange(syncedLayoutFromProps);
    }
  }, [layoutTree, onDockLayoutChange, syncedLayoutFromProps]);

  useEffect(() => {
    const body = document.body;
    if (dragState) {
      body.classList.add('layout-dragging');
      return () => {
        body.classList.remove('layout-dragging');
      };
    }

    body.classList.remove('layout-dragging');
    return undefined;
  }, [dragState]);

  useEffect(() => {
    const body = document.body;
    const activeResize = resizingSplitId !== null;
    body.classList.toggle('resize-dragging', activeResize);
    body.classList.toggle('resize-dragging-x', activeResize && resizeDirection === 'row');
    body.classList.toggle('resize-dragging-y', activeResize && resizeDirection === 'col');

    return () => {
      body.classList.remove('resize-dragging');
      body.classList.remove('resize-dragging-x');
      body.classList.remove('resize-dragging-y');
    };
  }, [resizingSplitId, resizeDirection]);

  const setDockNodeRef = useCallback((node: HTMLDivElement | null) => {
    dockRef.current = node;
  }, [dockRef]);

  const setLeafNodeRef = useCallback((leafId: string, node: HTMLDivElement | null) => {
    if (node) {
      leafNodeMapRef.current.set(leafId, node);
      return;
    }

    leafNodeMapRef.current.delete(leafId);
  }, []);

  const commitLayoutTree = useCallback((nextTree: LayoutNode) => {
    const cleaned = cleanupLayoutTree(nextTree);
    layoutTreeRef.current = cleaned;
    setLayoutTreeState(cleaned);
    onDockLayoutChange(cleaned);
  }, [onDockLayoutChange]);

  const hitTestLeaf = useCallback((x: number, y: number): LeafHit | null => {
    const elementAtPoint = document.elementFromPoint(x, y) as HTMLElement | null;
    const directLeaf = elementAtPoint?.closest('[data-layout-leaf-id]') as HTMLElement | null;
    if (directLeaf?.dataset.layoutLeafId) {
      return {
        leafId: directLeaf.dataset.layoutLeafId,
        rect: directLeaf.getBoundingClientRect(),
      };
    }

    for (const [leafId, node] of leafNodeMapRef.current) {
      const rect = node.getBoundingClientRect();
      if (isPointInsideRect({ x, y }, rect)) {
        return {
          leafId,
          rect,
        };
      }
    }

    return null;
  }, []);

  const updateDragTarget = useCallback((x: number, y: number) => {
    const hit = hitTestLeaf(x, y);

    setDragState((current) => {
      if (!current) {
        return current;
      }

      const targetLeaf = hit ? findLeafById(layoutTreeRef.current, hit.leafId) : null;
      const targetModule = targetLeaf?.moduleId ? instanceByIdRef.current.get(targetLeaf.moduleId) : null;
      const activeModule = instanceByIdRef.current.get(current.moduleId);
      const forceCenter = targetModule?.type === 'nav' && activeModule?.type !== 'nav';

      return {
        ...current,
        pointerX: x,
        pointerY: y,
        targetLeafId: hit?.leafId ?? null,
        dockHint: hit
          ? detectDockHint(hit.rect, x, y, targetLeaf?.moduleId !== null, forceCenter)
          : null,
      };
    });
  }, [hitTestLeaf]);

  const clearModuleDrag = useCallback(() => {
    dragStateRef.current = null;
    setDragState(null);
  }, []);

  const finalizeDrop = useCallback((pointerPoint: { x: number; y: number }) => {
    const currentDrag = dragStateRef.current;
    if (!currentDrag) {
      return;
    }

    let nextTree = layoutTreeRef.current;
    const dockBounds = dockRef.current?.getBoundingClientRect() ?? null;
    const droppedOutsideDock = dockBounds ? !isPointInsideRect(pointerPoint, dockBounds) : false;

    if (droppedOutsideDock) {
      onConvertDockToWidget(currentDrag.moduleId, pointerPoint);
      commitLayoutTree(nextTree);
      clearModuleDrag();
      return;
    }

    if (currentDrag.targetLeafId) {
      const targetLeaf = findLeafById(nextTree, currentDrag.targetLeafId);

      if (targetLeaf) {
        if (targetLeaf.moduleId === null) {
          nextTree = setLeafModule(nextTree, targetLeaf.id, currentDrag.moduleId);
        } else {
          const targetInstance = instanceByIdRef.current.get(targetLeaf.moduleId);
          const activeInstance = instanceByIdRef.current.get(currentDrag.moduleId);

          if (
            targetInstance
            && activeInstance
            && targetInstance.type === 'nav'
            && activeInstance.type !== 'nav'
          ) {
            onDockInstanceIntoNav(currentDrag.moduleId, targetInstance.id);
          } else {
            nextTree = splitLeafWithModule(nextTree, targetLeaf.id, currentDrag.moduleId, currentDrag.dockHint ?? 'right');
          }
        }
      } else {
        nextTree = setLeafModule(nextTree, currentDrag.originLeafId, currentDrag.moduleId);
      }
    } else {
      nextTree = setLeafModule(nextTree, currentDrag.originLeafId, currentDrag.moduleId);
    }

    commitLayoutTree(nextTree);
    clearModuleDrag();
  }, [clearModuleDrag, commitLayoutTree, dockRef, onConvertDockToWidget, onDockInstanceIntoNav]);

  const beginModuleDrag = useCallback((
    event: ReactPointerEvent<HTMLElement>,
    leafId: string,
    moduleId: string,
  ) => {
    if (event.button !== 0 || splitResizeRef.current) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setCompactDragState(null);
    const nextTree = setLeafModule(layoutTreeRef.current, leafId, null);
    layoutTreeRef.current = nextTree;
    setLayoutTreeState(nextTree);

    const nextDragState: DragState = {
      moduleId,
      originLeafId: leafId,
      pointerX: event.clientX,
      pointerY: event.clientY,
      targetLeafId: leafId,
      dockHint: 'center',
    };

    dragStateRef.current = nextDragState;
    setDragState(nextDragState);
  }, []);

  const beginSplitResize = useCallback((
    event: ReactPointerEvent<HTMLButtonElement>,
    splitId: string,
    direction: SplitDirection,
  ) => {
    if (event.button !== 0 || dragStateRef.current) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const splitNode = findSplitById(layoutTreeRef.current, splitId);
    const splitElement = event.currentTarget.parentElement;
    if (!splitNode || !splitElement) {
      return;
    }

    const rect = splitElement.getBoundingClientRect();
    const splitSize = direction === 'row' ? rect.width : rect.height;
    if (splitSize <= 0) {
      return;
    }

    const bounds = resolveSplitRatioBounds(splitNode, splitSize, instanceByIdRef.current);
    const startRatio = clamp(splitNode.ratio, bounds.minRatio, bounds.maxRatio);

    if (startRatio !== splitNode.ratio) {
      const normalizedTree = updateSplitRatio(layoutTreeRef.current, splitId, startRatio);
      layoutTreeRef.current = normalizedTree;
      setLayoutTreeState(normalizedTree);
    }

    splitResizeRef.current = {
      splitId,
      direction,
      startPointer: direction === 'row' ? event.clientX : event.clientY,
      startRatio,
      splitSize,
      minRatio: bounds.minRatio,
      maxRatio: bounds.maxRatio,
    };

    setResizingSplitId(splitId);
    setResizeDirection(direction);
  }, []);

  useEffect(() => {
    if (!dragState && !resizingSplitId) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const resizeState = splitResizeRef.current;
      if (resizeState) {
        const pointer = resizeState.direction === 'row' ? event.clientX : event.clientY;
        const deltaRatio = (pointer - resizeState.startPointer) / resizeState.splitSize;
        const nextRatio = clamp(
          resizeState.startRatio + deltaRatio,
          resizeState.minRatio,
          resizeState.maxRatio,
        );

        setLayoutTreeState((current) => {
          const next = updateSplitRatio(current, resizeState.splitId, nextRatio);
          layoutTreeRef.current = next;
          return next;
        });
        return;
      }

      if (dragStateRef.current) {
        updateDragTarget(event.clientX, event.clientY);
      }
    };

    const handlePointerEnd = (event: PointerEvent) => {
      const resizeState = splitResizeRef.current;
      if (resizeState) {
        splitResizeRef.current = null;
        setResizingSplitId(null);
        setResizeDirection(null);
        commitLayoutTree(layoutTreeRef.current);
        return;
      }

      if (dragStateRef.current) {
        finalizeDrop({
          x: event.clientX,
          y: event.clientY,
        });
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [commitLayoutTree, dragState, finalizeDrop, resizingSplitId, updateDragTarget]);

  const clearCompactDragState = useCallback(() => {
    setCompactDragState(null);
  }, []);

  const resolveCompactDropTarget = useCallback((point: { x: number; y: number }) => {
    const insideDock = dockRef.current
      ? isPointInsideRect(point, dockRef.current.getBoundingClientRect())
      : false;

    const hit = hitTestLeaf(point.x, point.y);
    const targetLeaf = hit ? findLeafById(layoutTreeRef.current, hit.leafId) : null;
    const dockHint = hit
      ? detectDockHint(hit.rect, point.x, point.y, targetLeaf?.moduleId !== null)
      : null;

    return {
      insideDock,
      hit,
      dockHint,
    };
  }, [dockRef, hitTestLeaf]);

  const updateCompactDragPreview = useCallback((payload: NavCompactDragPayload, point: { x: number; y: number }) => {
    const { insideDock, hit, dockHint } = resolveCompactDropTarget(point);
    if (!insideDock) {
      clearCompactDragState();
      return false;
    }

    setCompactDragState({
      payload,
      pointerX: point.x,
      pointerY: point.y,
      targetLeafId: hit?.leafId ?? null,
      dockHint,
    });

    return true;
  }, [clearCompactDragState, resolveCompactDropTarget]);

  const performCompactDrop = useCallback((payload: NavCompactDragPayload, point: { x: number; y: number }) => {
    const { insideDock, hit, dockHint } = resolveCompactDropTarget(point);
    if (!insideDock) {
      clearCompactDragState();
      document.body.classList.remove('nav-compact-native-drag');
      endNavCompactDrag();
      return false;
    }

    let nextTree = removeModuleFromLayout(layoutTreeRef.current, payload.compactInstanceId);
    if (hit?.leafId) {
      const insertionLeaf = findLeafById(nextTree, hit.leafId);
      if (!insertionLeaf) {
        nextTree = insertModuleIntoLayout(nextTree, payload.compactInstanceId, dockHint ?? 'right');
      } else if (insertionLeaf.moduleId === null) {
        nextTree = setLeafModule(nextTree, insertionLeaf.id, payload.compactInstanceId);
      } else {
        nextTree = splitLeafWithModule(nextTree, insertionLeaf.id, payload.compactInstanceId, dockHint ?? 'right');
      }
    } else {
      nextTree = insertModuleIntoLayout(nextTree, payload.compactInstanceId, dockHint ?? 'right');
    }

    commitLayoutTree(nextTree);
    onRestoreModuleFromNav(payload.navInstanceId, payload.compactInstanceId);
    clearCompactDragState();
    document.body.classList.remove('nav-compact-native-drag');
    endNavCompactDrag();
    return true;
  }, [clearCompactDragState, commitLayoutTree, onRestoreModuleFromNav, resolveCompactDropTarget]);

  const handleNativeCompactDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const transfer = event.dataTransfer;
    const payload = getActiveNavCompactDragPayload() ?? (transfer ? readNavCompactDragPayload(transfer) : null);
    if (!payload) {
      return;
    }

    const accepted = updateCompactDragPreview(payload, {
      x: event.clientX,
      y: event.clientY,
    });
    if (!accepted) {
      return;
    }

    event.preventDefault();
    if (transfer) {
      transfer.dropEffect = 'move';
    }
  };

  const handleNativeCompactDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    const relatedTarget = event.relatedTarget as Node | null;
    if (relatedTarget && event.currentTarget.contains(relatedTarget)) {
      return;
    }

    clearCompactDragState();
  };

  const handleNativeCompactDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const transfer = event.dataTransfer;
    if (!transfer) {
      return;
    }

    const payload = getActiveNavCompactDragPayload() ?? readNavCompactDragPayload(transfer);
    if (!payload) {
      return;
    }

    const accepted = performCompactDrop(payload, {
      x: event.clientX,
      y: event.clientY,
    });
    if (!accepted) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  };

  useEffect(() => {
    const handleWindowDragOver = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      const payload = getActiveNavCompactDragPayload() ?? (transfer ? readNavCompactDragPayload(transfer) : null);
      if (!payload) {
        return;
      }

      const accepted = updateCompactDragPreview(payload, {
        x: event.clientX,
        y: event.clientY,
      });
      if (!accepted) {
        return;
      }

      event.preventDefault();
      if (transfer) {
        transfer.dropEffect = 'move';
      }
    };

    const handleWindowDrop = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      const payload = getActiveNavCompactDragPayload() ?? (transfer ? readNavCompactDragPayload(transfer) : null);
      if (!payload) {
        return;
      }

      const accepted = performCompactDrop(payload, {
        x: event.clientX,
        y: event.clientY,
      });
      if (!accepted) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
    };

    const handleWindowDragEnd = () => {
      clearCompactDragState();
      document.body.classList.remove('nav-compact-native-drag');
      endNavCompactDrag();
    };

    window.addEventListener('dragover', handleWindowDragOver, true);
    window.addEventListener('drop', handleWindowDrop, true);
    window.addEventListener('dragend', handleWindowDragEnd, true);

    return () => {
      window.removeEventListener('dragover', handleWindowDragOver, true);
      window.removeEventListener('drop', handleWindowDrop, true);
      window.removeEventListener('dragend', handleWindowDragEnd, true);
    };
  }, [clearCompactDragState, performCompactDrop, updateCompactDragPreview]);

  const activeDragInstance = dragState ? instanceById.get(dragState.moduleId) ?? null : null;
  const compactDragTargetLabel = compactDragState?.targetLeafId ? `Leaf ${compactDragState.targetLeafId}` : 'fora do dock';

  const renderLayoutNode = (node: LayoutNode): ReactNode => {
    if (node.type === 'leaf') {
      const leafInstance = node.moduleId ? instanceById.get(node.moduleId) ?? null : null;
      const moduleDropHint = dragState?.targetLeafId === node.id
        ? dragState.dockHint
        : (compactDragState?.targetLeafId === node.id ? compactDragState.dockHint : null);
      const isDropTarget = (
        (dragState?.targetLeafId === node.id && dragState.moduleId !== node.moduleId)
        || compactDragState?.targetLeafId === node.id
      );

      return (
        <div
          key={node.id}
          ref={(element) => setLeafNodeRef(node.id, element)}
          className={clsx(
            styles.layoutLeaf,
            leafInstance ? styles.layoutLeafOccupied : styles.layoutLeafEmpty,
            isDropTarget && styles.leafDropTarget,
          )}
          data-layout-leaf-id={node.id}
        >
          {leafInstance ? (
            <div
              className={clsx(styles.moduleCard, classNameForDockType(leafInstance.type))}
              onPointerDown={
                leafInstance.type === 'nav'
                  ? undefined
                  : (event) => beginModuleDrag(event, node.id, leafInstance.id)
              }
            >
              <ModuleFrame
                instanceId={leafInstance.id}
                moduleType={leafInstance.type}
                title={leafInstance.title}
                mode="dock"
                onContextMenu={onContextMenu}
              >
                <ModuleRenderer
                  instance={leafInstance}
                  mode="dock"
                  onConfigChange={(patch) => onConfigChange(leafInstance.id, patch)}
                />
              </ModuleFrame>
            </div>
          ) : (
            <div className={styles.emptyLeafHint}>
              <span>Solte modulo aqui</span>
            </div>
          )}

          {moduleDropHint ? (
            <div
              className={clsx(
                styles.layoutDockOverlay,
                dockHintOverlayClassName(moduleDropHint),
                `layout-dock-overlay--${moduleDropHint}`,
              )}
              aria-hidden
            />
          ) : null}
        </div>
      );
    }

    const isResizing = resizingSplitId === node.id;
    const growA = clamp(node.ratio, 0.01, 0.99);
    const growB = clamp(1 - node.ratio, 0.01, 0.99);
    const fixedSizeA = resolveFixedBranchSize(node.a, node.direction, instanceById);
    const fixedSizeB = resolveFixedBranchSize(node.b, node.direction, instanceById);
    const branchA = resolveBranchLayoutPresentation(node.direction, fixedSizeA, fixedSizeB, growA);
    const branchB = resolveBranchLayoutPresentation(node.direction, fixedSizeB, fixedSizeA, growB);

    return (
      <div
        key={node.id}
        className={clsx(
          styles.layoutSplit,
          node.direction === 'row' ? styles.layoutSplitRow : styles.layoutSplitCol,
        )}
        data-layout-split-id={node.id}
      >
        <div
          className={clsx(
            styles.layoutBranch,
            branchA.className,
          )}
          style={branchA.style}
        >
          {renderLayoutNode(node.a)}
        </div>

        <button
          type="button"
          className={clsx(
            styles.splitHandle,
            node.direction === 'row' ? styles.splitHandleRow : styles.splitHandleCol,
            isResizing && styles.splitHandleActive,
          )}
          aria-label="Redimensionar painel"
          onPointerDown={(event) => beginSplitResize(event, node.id, node.direction)}
        >
          <span className={styles.splitHandleGrip} />
        </button>

        <div
          className={clsx(
            styles.layoutBranch,
            branchB.className,
          )}
          style={branchB.style}
        >
          {renderLayoutNode(node.b)}
        </div>
      </div>
    );
  };

  const dragOverlay = (
    dragState
      ? createPortal(
        <div
          className={clsx(
            styles.dragOverlay,
            activeDragInstance?.type !== 'nav' && styles.dragOverlayModule,
          )}
          style={{
            left: `${dragState.pointerX + DRAG_OVERLAY_OFFSET}px`,
            top: `${dragState.pointerY + DRAG_OVERLAY_OFFSET}px`,
          }}
        >
          {activeDragInstance ? activeDragInstance.title : 'Movendo modulo'}
        </div>,
        document.body,
      )
      : compactDragState
        ? createPortal(
          <div
            className={clsx(styles.dragOverlay, styles.dragOverlayPreview)}
            style={{
              left: `${compactDragState.pointerX + DRAG_OVERLAY_OFFSET}px`,
              top: `${compactDragState.pointerY + DRAG_OVERLAY_OFFSET}px`,
            }}
          >
            {`Solte para restaurar em ${compactDragTargetLabel}`}
          </div>,
          document.body,
        )
        : null
  );

  const renderTree = (dragState || resizingSplitId)
    ? layoutTreeState
    : syncedLayoutFromProps;

  return (
    <div
      ref={setDockNodeRef}
      className={clsx(
        styles.dockRoot,
        compactDragState && styles.dockRootHighlighted,
      )}
      onContextMenu={(event) => onContextMenu(event)}
      onDragEnter={handleNativeCompactDragOver}
      onDragOverCapture={handleNativeCompactDragOver}
      onDragOver={handleNativeCompactDragOver}
      onDragLeave={handleNativeCompactDragLeave}
      onDropCapture={handleNativeCompactDrop}
      onDrop={handleNativeCompactDrop}
    >
      {compactDragState ? (
        <div className={clsx(styles.compactRestoreHint, styles.compactRestoreHintActive)} aria-live="polite">
          <strong>Reencaixar modulo do Nav</strong>
          <span>{`Alvo: ${compactDragTargetLabel}`}</span>
        </div>
      ) : null}

      <div
        className={styles.compactDropSurface}
        onDragEnter={handleNativeCompactDragOver}
        onDragOverCapture={handleNativeCompactDragOver}
        onDragOver={handleNativeCompactDragOver}
        onDragLeave={handleNativeCompactDragLeave}
        onDropCapture={handleNativeCompactDrop}
        onDrop={handleNativeCompactDrop}
        aria-hidden
      />

      <div className={styles.layoutTree}>
        {renderLayoutNode(renderTree)}
      </div>

      {dragOverlay}
    </div>
  );
}
