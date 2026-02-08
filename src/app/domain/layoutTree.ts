export type SplitDirection = 'row' | 'col';
export type DockHint = 'left' | 'right' | 'top' | 'bottom' | 'center';

export interface LayoutLeafNode {
  id: string;
  type: 'leaf';
  moduleId: string | null;
}

export interface LayoutSplitNode {
  id: string;
  type: 'split';
  direction: SplitDirection;
  ratio: number;
  a: LayoutNode;
  b: LayoutNode;
}

export type LayoutNode = LayoutLeafNode | LayoutSplitNode;

const MIN_SPLIT_RATIO = 0.08;
const MAX_SPLIT_RATIO = 0.92;
let nodeSequence = 0;

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }

  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, value));
}

function createNodeId(prefix: 'leaf' | 'split'): string {
  nodeSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${nodeSequence.toString(36)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function dedupeModuleIds(moduleIds: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  moduleIds.forEach((moduleId) => {
    if (seen.has(moduleId)) {
      return;
    }

    seen.add(moduleId);
    unique.push(moduleId);
  });

  return unique;
}

function buildBalancedTree(moduleIds: string[], direction: SplitDirection = 'row'): LayoutNode {
  if (moduleIds.length === 0) {
    return createLayoutLeaf(null);
  }

  if (moduleIds.length === 1) {
    return createLayoutLeaf(moduleIds[0]);
  }

  const midpoint = Math.ceil(moduleIds.length / 2);
  const nextDirection: SplitDirection = direction === 'row' ? 'col' : 'row';

  return createLayoutSplit(
    direction,
    buildBalancedTree(moduleIds.slice(0, midpoint), nextDirection),
    buildBalancedTree(moduleIds.slice(midpoint), nextDirection),
    0.5,
  );
}

function isLeafNode(node: LayoutNode): node is LayoutLeafNode {
  return node.type === 'leaf';
}

function isNodeEmpty(node: LayoutNode): boolean {
  if (isLeafNode(node)) {
    return node.moduleId === null;
  }

  return isNodeEmpty(node.a) && isNodeEmpty(node.b);
}

export function createLayoutLeaf(moduleId: string | null = null, id?: string): LayoutLeafNode {
  return {
    id: id ?? createNodeId('leaf'),
    type: 'leaf',
    moduleId,
  };
}

export function createLayoutSplit(
  direction: SplitDirection,
  a: LayoutNode,
  b: LayoutNode,
  ratio = 0.5,
  id?: string,
): LayoutSplitNode {
  return {
    id: id ?? createNodeId('split'),
    type: 'split',
    direction,
    ratio: clampRatio(ratio),
    a,
    b,
  };
}

export function createEmptyLayoutTree(): LayoutLeafNode {
  return createLayoutLeaf(null);
}

export function collectLayoutLeaves(node: LayoutNode): LayoutLeafNode[] {
  if (isLeafNode(node)) {
    return [node];
  }

  return [
    ...collectLayoutLeaves(node.a),
    ...collectLayoutLeaves(node.b),
  ];
}

export function findLeafById(node: LayoutNode, leafId: string): LayoutLeafNode | null {
  if (isLeafNode(node)) {
    return node.id === leafId ? node : null;
  }

  return findLeafById(node.a, leafId) ?? findLeafById(node.b, leafId);
}

export function findSplitById(node: LayoutNode, splitId: string): LayoutSplitNode | null {
  if (isLeafNode(node)) {
    return null;
  }

  if (node.id === splitId) {
    return node;
  }

  return findSplitById(node.a, splitId) ?? findSplitById(node.b, splitId);
}

export function setLeafModule(node: LayoutNode, leafId: string, moduleId: string | null): LayoutNode {
  if (isLeafNode(node)) {
    if (node.id !== leafId || node.moduleId === moduleId) {
      return node;
    }

    return {
      ...node,
      moduleId,
    };
  }

  const nextA = setLeafModule(node.a, leafId, moduleId);
  const nextB = setLeafModule(node.b, leafId, moduleId);
  if (nextA === node.a && nextB === node.b) {
    return node;
  }

  return {
    ...node,
    a: nextA,
    b: nextB,
  };
}

export function removeModuleFromLayout(node: LayoutNode, moduleId: string): LayoutNode {
  if (isLeafNode(node)) {
    if (node.moduleId !== moduleId) {
      return node;
    }

    return {
      ...node,
      moduleId: null,
    };
  }

  const nextA = removeModuleFromLayout(node.a, moduleId);
  const nextB = removeModuleFromLayout(node.b, moduleId);
  if (nextA === node.a && nextB === node.b) {
    return node;
  }

  return {
    ...node,
    a: nextA,
    b: nextB,
  };
}

export function updateSplitRatio(node: LayoutNode, splitId: string, ratio: number): LayoutNode {
  if (isLeafNode(node)) {
    return node;
  }

  if (node.id === splitId) {
    return {
      ...node,
      ratio: clampRatio(ratio),
    };
  }

  const nextA = updateSplitRatio(node.a, splitId, ratio);
  const nextB = updateSplitRatio(node.b, splitId, ratio);
  if (nextA === node.a && nextB === node.b) {
    return node;
  }

  return {
    ...node,
    a: nextA,
    b: nextB,
  };
}

export function splitLeafWithModule(
  node: LayoutNode,
  leafId: string,
  moduleId: string,
  hint: DockHint,
): LayoutNode {
  if (isLeafNode(node)) {
    if (node.id !== leafId) {
      return node;
    }

    if (node.moduleId === null || hint === 'center') {
      return {
        ...node,
        moduleId,
      };
    }

    const existingLeaf = createLayoutLeaf(node.moduleId, node.id);
    const incomingLeaf = createLayoutLeaf(moduleId);
    const direction: SplitDirection = hint === 'left' || hint === 'right' ? 'row' : 'col';

    if (hint === 'left' || hint === 'top') {
      return createLayoutSplit(direction, incomingLeaf, existingLeaf, 0.5);
    }

    return createLayoutSplit(direction, existingLeaf, incomingLeaf, 0.5);
  }

  const nextA = splitLeafWithModule(node.a, leafId, moduleId, hint);
  const nextB = splitLeafWithModule(node.b, leafId, moduleId, hint);
  if (nextA === node.a && nextB === node.b) {
    return node;
  }

  return {
    ...node,
    a: nextA,
    b: nextB,
  };
}

export function insertModuleIntoLayout(
  node: LayoutNode,
  moduleId: string,
  hint: DockHint = 'right',
): LayoutNode {
  let nextTree = removeModuleFromLayout(node, moduleId);
  const leaves = collectLayoutLeaves(nextTree);
  const emptyLeaf = leaves.find((leaf) => leaf.moduleId === null);
  if (emptyLeaf) {
    return setLeafModule(nextTree, emptyLeaf.id, moduleId);
  }

  const targetLeaf = leaves.at(-1);
  if (!targetLeaf) {
    return createLayoutLeaf(moduleId);
  }

  nextTree = splitLeafWithModule(nextTree, targetLeaf.id, moduleId, hint);
  return nextTree;
}

export function cleanupLayoutTree(node: LayoutNode): LayoutNode {
  if (isLeafNode(node)) {
    return node;
  }

  const cleanA = cleanupLayoutTree(node.a);
  const cleanB = cleanupLayoutTree(node.b);
  const aEmpty = isNodeEmpty(cleanA);
  const bEmpty = isNodeEmpty(cleanB);

  if (aEmpty && bEmpty) {
    const fallbackLeaf = collectLayoutLeaves(cleanA)[0] ?? collectLayoutLeaves(cleanB)[0] ?? createLayoutLeaf(null);
    return createLayoutLeaf(null, fallbackLeaf.id);
  }

  if (aEmpty && !bEmpty) {
    return cleanB;
  }

  if (bEmpty && !aEmpty) {
    return cleanA;
  }

  return {
    ...node,
    ratio: clampRatio(node.ratio),
    a: cleanA,
    b: cleanB,
  };
}

export function syncLayoutTreeWithModules(
  layoutTree: LayoutNode | null,
  moduleIds: string[],
): LayoutNode {
  const uniqueModuleIds = dedupeModuleIds(moduleIds);
  if (uniqueModuleIds.length === 0) {
    if (layoutTree) {
      const existingLeaf = collectLayoutLeaves(layoutTree)[0];
      if (existingLeaf) {
        return createLayoutLeaf(null, existingLeaf.id);
      }
    }
    return createLayoutLeaf(null);
  }

  let nextTree = layoutTree ? cleanupLayoutTree(layoutTree) : buildBalancedTree(uniqueModuleIds, 'row');
  const allowed = new Set(uniqueModuleIds);
  const seen = new Set<string>();

  collectLayoutLeaves(nextTree).forEach((leaf) => {
    if (leaf.moduleId === null) {
      return;
    }

    if (!allowed.has(leaf.moduleId) || seen.has(leaf.moduleId)) {
      nextTree = setLeafModule(nextTree, leaf.id, null);
      return;
    }

    seen.add(leaf.moduleId);
  });

  uniqueModuleIds.forEach((moduleId) => {
    if (seen.has(moduleId)) {
      return;
    }

    nextTree = insertModuleIntoLayout(nextTree, moduleId, 'right');
    seen.add(moduleId);
  });

  return cleanupLayoutTree(nextTree);
}

export function areLayoutNodesEqual(a: LayoutNode | null | undefined, b: LayoutNode | null | undefined): boolean {
  if (a === b) {
    return true;
  }

  if (!a || !b || a.type !== b.type || a.id !== b.id) {
    return false;
  }

  if (a.type === 'leaf' && b.type === 'leaf') {
    return a.moduleId === b.moduleId;
  }

  if (a.type === 'split' && b.type === 'split') {
    return (
      a.direction === b.direction
      && a.ratio === b.ratio
      && areLayoutNodesEqual(a.a, b.a)
      && areLayoutNodesEqual(a.b, b.b)
    );
  }

  return false;
}

function hydrateLayoutNode(value: unknown, depth: number): LayoutNode | null {
  if (!isObject(value) || depth > 64) {
    return null;
  }

  if (value.type === 'leaf') {
    const id = typeof value.id === 'string' && value.id.length > 0
      ? value.id
      : createNodeId('leaf');
    const moduleId = typeof value.moduleId === 'string' ? value.moduleId : null;
    return createLayoutLeaf(moduleId, id);
  }

  if (value.type === 'split') {
    const direction: SplitDirection = value.direction === 'col' ? 'col' : 'row';
    const a = hydrateLayoutNode(value.a, depth + 1);
    const b = hydrateLayoutNode(value.b, depth + 1);
    if (!a || !b) {
      return null;
    }

    const id = typeof value.id === 'string' && value.id.length > 0
      ? value.id
      : createNodeId('split');
    const ratio = typeof value.ratio === 'number' ? value.ratio : 0.5;
    return createLayoutSplit(direction, a, b, ratio, id);
  }

  return null;
}

export function hydrateLayoutTree(value: unknown): LayoutNode | null {
  return hydrateLayoutNode(value, 0);
}
