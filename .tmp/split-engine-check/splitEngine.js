export const SPLIT_ENGINE_VERSION = 1;
export const SPLIT_GRID_SIZE_PX = 10;
export const SPLIT_EDGE_SNAP_THRESHOLD_PX = 12;
export const EMPTY_PANE_MIN_W = 80;
export const EMPTY_PANE_MIN_H = 80;
export const DROP_ZONE_EDGE_RATIO = 0.2;
export const DROP_ZONE_MIN_EDGE_PX = 40;
export const DROP_ZONE_MAX_EDGE_PX = 120;
function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}
function normalizePositive(value, fallback) {
    if (!isFiniteNumber(value)) {
        return fallback;
    }
    return Math.max(1, Math.round(value));
}
function normalizeNonNegative(value, fallback) {
    if (!isFiniteNumber(value)) {
        return fallback;
    }
    return Math.max(0, Math.round(value));
}
function normalizeConstraints(input) {
    const minW = normalizePositive(input?.minW, EMPTY_PANE_MIN_W);
    const minH = normalizePositive(input?.minH, EMPTY_PANE_MIN_H);
    const preferredWRaw = input?.preferredW;
    const preferredHRaw = input?.preferredH;
    const preferredW = isFiniteNumber(preferredWRaw) ? Math.max(minW, Math.round(preferredWRaw)) : undefined;
    const preferredH = isFiniteNumber(preferredHRaw) ? Math.max(minH, Math.round(preferredHRaw)) : undefined;
    return {
        minW,
        minH,
        preferredW,
        preferredH,
    };
}
function emptyPaneConstraints() {
    return {
        minW: EMPTY_PANE_MIN_W,
        minH: EMPTY_PANE_MIN_H,
    };
}
function createPaneNode(id, content = null, constraints = emptyPaneConstraints()) {
    return {
        id,
        type: 'pane',
        content,
        constraints: normalizeConstraints(constraints),
    };
}
function parseNumericSuffix(id) {
    const match = id.match(/-(\d+)$/);
    if (!match) {
        return 0;
    }
    const numeric = Number.parseInt(match[1], 10);
    return Number.isFinite(numeric) ? numeric : 0;
}
function deriveNextNumericId(nodes) {
    let max = 0;
    Object.keys(nodes).forEach((id) => {
        max = Math.max(max, parseNumericSuffix(id));
    });
    return max + 1;
}
function allocateNodeId(nodes, prefix) {
    let numeric = deriveNextNumericId(nodes);
    let candidate = `${prefix}-${numeric}`;
    while (nodes[candidate]) {
        numeric += 1;
        candidate = `${prefix}-${numeric}`;
    }
    return candidate;
}
function buildParentLookup(state) {
    const parentByChildId = {};
    Object.values(state.nodes).forEach((node) => {
        if (node.type !== 'split') {
            return;
        }
        parentByChildId[node.childA] = {
            parentId: node.id,
            side: 'A',
        };
        parentByChildId[node.childB] = {
            parentId: node.id,
            side: 'B',
        };
    });
    return parentByChildId;
}
function replaceNodeReference(state, targetNodeId, replacementNodeId) {
    if (targetNodeId === replacementNodeId) {
        return state;
    }
    const parentLookup = buildParentLookup(state);
    const parentEntry = parentLookup[targetNodeId];
    if (!parentEntry) {
        if (state.rootId !== targetNodeId) {
            return state;
        }
        return {
            ...state,
            rootId: replacementNodeId,
        };
    }
    const parent = state.nodes[parentEntry.parentId];
    if (!parent || parent.type !== 'split') {
        return state;
    }
    const nextNodes = {
        ...state.nodes,
        [parent.id]: {
            ...parent,
            childA: parentEntry.side === 'A' ? replacementNodeId : parent.childA,
            childB: parentEntry.side === 'B' ? replacementNodeId : parent.childB,
        },
    };
    return {
        ...state,
        nodes: nextNodes,
    };
}
function isPaneEmpty(node) {
    return !!node && node.type === 'pane' && node.content === null;
}
function directionMinForNode(direction, constraints) {
    return direction === 'col' ? constraints.minW : constraints.minH;
}
function directionSizeForRect(direction, rect) {
    return direction === 'col' ? rect.w : rect.h;
}
function computeRatioBoundsForChildren(direction, childAConstraints, childBConstraints) {
    const minA = directionMinForNode(direction, childAConstraints);
    const minB = directionMinForNode(direction, childBConstraints);
    const total = minA + minB;
    if (total <= 0) {
        return {
            minRatio: 0,
            maxRatio: 1,
        };
    }
    const minRatio = minA / total;
    const maxRatio = 1 - (minB / total);
    return {
        minRatio: clamp(minRatio, 0, 1),
        maxRatio: clamp(maxRatio, 0, 1),
    };
}
function computeSplitAxisSizes(split, splitRect, childAConstraints, childBConstraints) {
    const axisSize = Math.max(0, directionSizeForRect(split.direction, splitRect));
    const gap = Math.max(0, split.gap);
    const available = Math.max(0, axisSize - gap);
    const minA = directionMinForNode(split.direction, childAConstraints);
    const minB = directionMinForNode(split.direction, childBConstraints);
    if (available <= 0) {
        return {
            sizeA: 0,
            sizeB: 0,
            available,
        };
    }
    const totalMin = minA + minB;
    if (totalMin > available) {
        if (totalMin <= 0) {
            return {
                sizeA: available / 2,
                sizeB: available / 2,
                available,
            };
        }
        const weightedA = available * (minA / totalMin);
        return {
            sizeA: weightedA,
            sizeB: available - weightedA,
            available,
        };
    }
    const lower = minA;
    const upper = available - minB;
    const requested = available * clamp(split.ratio, 0, 1);
    const sizeA = clamp(requested, lower, upper);
    return {
        sizeA,
        sizeB: available - sizeA,
        available,
    };
}
function getSubtreeConstraintsInternal(state, nodeId, memo) {
    const cached = memo.get(nodeId);
    if (cached) {
        return cached;
    }
    const node = state.nodes[nodeId];
    if (!node) {
        const fallback = emptyPaneConstraints();
        memo.set(nodeId, fallback);
        return fallback;
    }
    if (node.type === 'pane') {
        const paneConstraints = normalizeConstraints(node.constraints);
        memo.set(nodeId, paneConstraints);
        return paneConstraints;
    }
    const childA = getSubtreeConstraintsInternal(state, node.childA, memo);
    const childB = getSubtreeConstraintsInternal(state, node.childB, memo);
    if (node.direction === 'col') {
        const combined = {
            minW: childA.minW + node.gap + childB.minW,
            minH: Math.max(childA.minH, childB.minH),
            preferredW: (childA.preferredW ?? childA.minW) + node.gap + (childB.preferredW ?? childB.minW),
            preferredH: Math.max(childA.preferredH ?? childA.minH, childB.preferredH ?? childB.minH),
        };
        memo.set(nodeId, combined);
        return combined;
    }
    const combined = {
        minW: Math.max(childA.minW, childB.minW),
        minH: childA.minH + node.gap + childB.minH,
        preferredW: Math.max(childA.preferredW ?? childA.minW, childB.preferredW ?? childB.minW),
        preferredH: (childA.preferredH ?? childA.minH) + node.gap + (childB.preferredH ?? childB.minH),
    };
    memo.set(nodeId, combined);
    return combined;
}
function splitPaneInternal(state, paneId, direction, placement) {
    const paneNode = state.nodes[paneId];
    if (!paneNode || paneNode.type !== 'pane') {
        return {
            state,
            splitId: '',
            paneAId: '',
            paneBId: '',
        };
    }
    const nextNodes = {
        ...state.nodes,
    };
    const createdPaneId = allocateNodeId(nextNodes, 'pane');
    nextNodes[createdPaneId] = createPaneNode(createdPaneId, null, emptyPaneConstraints());
    const splitId = allocateNodeId(nextNodes, 'split');
    const paneAId = placement === 'keepA' ? paneId : createdPaneId;
    const paneBId = placement === 'keepB' ? paneId : createdPaneId;
    nextNodes[splitId] = {
        id: splitId,
        type: 'split',
        direction,
        ratio: 0.5,
        childA: paneAId,
        childB: paneBId,
        gap: 10,
    };
    let nextState = {
        ...state,
        nodes: nextNodes,
    };
    nextState = replaceNodeReference(nextState, paneId, splitId);
    const splitNode = nextState.nodes[splitId];
    if (splitNode && splitNode.type === 'split') {
        const memo = new Map();
        const childAConstraints = getSubtreeConstraintsInternal(nextState, splitNode.childA, memo);
        const childBConstraints = getSubtreeConstraintsInternal(nextState, splitNode.childB, memo);
        const ratioBounds = computeRatioBoundsForChildren(direction, childAConstraints, childBConstraints);
        const ratio = clamp(0.5, ratioBounds.minRatio, ratioBounds.maxRatio);
        nextState = {
            ...nextState,
            nodes: {
                ...nextState.nodes,
                [splitId]: {
                    ...splitNode,
                    ratio,
                },
            },
        };
    }
    return {
        state: nextState,
        splitId,
        paneAId,
        paneBId,
    };
}
function resolveDividerRect(split, splitRect, sizeA) {
    if (split.direction === 'col') {
        return {
            x: splitRect.x + sizeA,
            y: splitRect.y,
            w: split.gap,
            h: splitRect.h,
        };
    }
    return {
        x: splitRect.x,
        y: splitRect.y + sizeA,
        w: splitRect.w,
        h: split.gap,
    };
}
function collapseSplitIfPossible(state, splitId) {
    const splitNode = state.nodes[splitId];
    if (!splitNode || splitNode.type !== 'split') {
        return {
            state,
            collapsed: false,
            survivorId: null,
        };
    }
    const childA = state.nodes[splitNode.childA];
    const childB = state.nodes[splitNode.childB];
    const childAEmpty = isPaneEmpty(childA);
    const childBEmpty = isPaneEmpty(childB);
    if (!childAEmpty && !childBEmpty) {
        return {
            state,
            collapsed: false,
            survivorId: null,
        };
    }
    const survivorId = childAEmpty && !childBEmpty
        ? splitNode.childB
        : splitNode.childA;
    const toDelete = childAEmpty && childBEmpty
        ? (splitNode.childA === survivorId ? splitNode.childB : splitNode.childA)
        : (childAEmpty ? splitNode.childA : splitNode.childB);
    const parentLookup = buildParentLookup(state);
    const parentEntry = parentLookup[splitId];
    const nextNodes = {
        ...state.nodes,
    };
    delete nextNodes[splitId];
    delete nextNodes[toDelete];
    if (!parentEntry) {
        return {
            state: {
                ...state,
                rootId: survivorId,
                nodes: nextNodes,
            },
            collapsed: true,
            survivorId,
        };
    }
    const parentNode = nextNodes[parentEntry.parentId];
    if (!parentNode || parentNode.type !== 'split') {
        return {
            state,
            collapsed: false,
            survivorId: null,
        };
    }
    nextNodes[parentNode.id] = {
        ...parentNode,
        childA: parentEntry.side === 'A' ? survivorId : parentNode.childA,
        childB: parentEntry.side === 'B' ? survivorId : parentNode.childB,
    };
    return {
        state: {
            ...state,
            nodes: nextNodes,
        },
        collapsed: true,
        survivorId,
    };
}
function collapseUpwards(state, startNodeId) {
    let currentState = state;
    let currentNodeId = startNodeId;
    while (currentNodeId) {
        const parentLookup = buildParentLookup(currentState);
        const parentEntry = parentLookup[currentNodeId];
        if (!parentEntry) {
            break;
        }
        const collapseResult = collapseSplitIfPossible(currentState, parentEntry.parentId);
        if (!collapseResult.collapsed) {
            currentNodeId = parentEntry.parentId;
            continue;
        }
        currentState = collapseResult.state;
        currentNodeId = collapseResult.survivorId;
    }
    return currentState;
}
function validateAndNormalizeState(input) {
    if (typeof input !== 'object' || input === null) {
        return null;
    }
    const raw = input;
    if (typeof raw.rootId !== 'string') {
        return null;
    }
    if (typeof raw.nodes !== 'object' || raw.nodes === null) {
        return null;
    }
    const rawNodes = raw.nodes;
    const nodes = {};
    for (const [id, rawNode] of Object.entries(rawNodes)) {
        if (typeof rawNode !== 'object' || rawNode === null) {
            continue;
        }
        const node = rawNode;
        if (node.type === 'pane') {
            const rawConstraints = (typeof node.constraints === 'object' && node.constraints !== null
                ? node.constraints
                : {});
            const content = (node.content === null || typeof node.content === 'object')
                ? node.content
                : null;
            nodes[id] = {
                id,
                type: 'pane',
                content,
                constraints: normalizeConstraints(rawConstraints),
            };
            continue;
        }
        if (node.type === 'split') {
            const direction = node.direction === 'row' ? 'row' : (node.direction === 'col' ? 'col' : null);
            if (!direction || typeof node.childA !== 'string' || typeof node.childB !== 'string') {
                continue;
            }
            nodes[id] = {
                id,
                type: 'split',
                direction,
                ratio: isFiniteNumber(node.ratio) ? clamp(node.ratio, 0, 1) : 0.5,
                childA: node.childA,
                childB: node.childB,
                gap: normalizeNonNegative(node.gap, 10),
            };
        }
    }
    if (!nodes[raw.rootId]) {
        return null;
    }
    const reachable = new Set();
    const inStack = new Set();
    const parentCount = {};
    const dfs = (nodeId) => {
        if (inStack.has(nodeId)) {
            return false;
        }
        if (reachable.has(nodeId)) {
            return true;
        }
        const node = nodes[nodeId];
        if (!node) {
            return false;
        }
        inStack.add(nodeId);
        if (node.type === 'split') {
            if (!nodes[node.childA] || !nodes[node.childB]) {
                return false;
            }
            parentCount[node.childA] = (parentCount[node.childA] ?? 0) + 1;
            parentCount[node.childB] = (parentCount[node.childB] ?? 0) + 1;
            if (parentCount[node.childA] > 1 || parentCount[node.childB] > 1) {
                return false;
            }
            if (!dfs(node.childA) || !dfs(node.childB)) {
                return false;
            }
        }
        inStack.delete(nodeId);
        reachable.add(nodeId);
        return true;
    };
    if (!dfs(raw.rootId)) {
        return null;
    }
    const normalizedNodes = {};
    reachable.forEach((id) => {
        normalizedNodes[id] = nodes[id];
    });
    return {
        version: SPLIT_ENGINE_VERSION,
        rootId: raw.rootId,
        nodes: normalizedNodes,
    };
}
function snapAxisSize(valuePx, minPx, maxPx, totalPx, gridSize = SPLIT_GRID_SIZE_PX, edgeThreshold = SPLIT_EDGE_SNAP_THRESHOLD_PX) {
    const clamped = clamp(valuePx, minPx, maxPx);
    const gridTarget = Math.round(clamped / gridSize) * gridSize;
    let snapped = Math.abs(gridTarget - clamped) <= edgeThreshold ? gridTarget : clamped;
    const alignmentTargets = [minPx, maxPx, totalPx / 2, totalPx / 3, (2 * totalPx) / 3];
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestTarget = null;
    alignmentTargets.forEach((target) => {
        const distance = Math.abs(snapped - target);
        if (distance <= edgeThreshold && distance < bestDistance) {
            bestDistance = distance;
            bestTarget = target;
        }
    });
    if (bestTarget !== null) {
        snapped = bestTarget;
    }
    return clamp(snapped, minPx, maxPx);
}
export function createSplitEngineState() {
    const rootPaneId = 'pane-1';
    return {
        version: SPLIT_ENGINE_VERSION,
        rootId: rootPaneId,
        nodes: {
            [rootPaneId]: createPaneNode(rootPaneId, null, emptyPaneConstraints()),
        },
    };
}
export function listPaneIds(state) {
    return Object.values(state.nodes)
        .filter((node) => node.type === 'pane')
        .map((pane) => pane.id);
}
export function getSubtreeConstraints(state, nodeId) {
    return getSubtreeConstraintsInternal(state, nodeId, new Map());
}
export function solveLayout(state, rootRect) {
    const rectByNodeId = {};
    const paneRects = {};
    const dividerBySplitId = {};
    const constraintMemo = new Map();
    const solveNode = (nodeId, rect) => {
        const node = state.nodes[nodeId];
        if (!node) {
            return;
        }
        rectByNodeId[nodeId] = rect;
        if (node.type === 'pane') {
            paneRects[nodeId] = rect;
            return;
        }
        const childAConstraints = getSubtreeConstraintsInternal(state, node.childA, constraintMemo);
        const childBConstraints = getSubtreeConstraintsInternal(state, node.childB, constraintMemo);
        const splitSizes = computeSplitAxisSizes(node, rect, childAConstraints, childBConstraints);
        const dividerRect = resolveDividerRect(node, rect, splitSizes.sizeA);
        dividerBySplitId[node.id] = dividerRect;
        if (node.direction === 'col') {
            solveNode(node.childA, {
                x: rect.x,
                y: rect.y,
                w: splitSizes.sizeA,
                h: rect.h,
            });
            solveNode(node.childB, {
                x: rect.x + splitSizes.sizeA + node.gap,
                y: rect.y,
                w: splitSizes.sizeB,
                h: rect.h,
            });
            return;
        }
        solveNode(node.childA, {
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: splitSizes.sizeA,
        });
        solveNode(node.childB, {
            x: rect.x,
            y: rect.y + splitSizes.sizeA + node.gap,
            w: rect.w,
            h: splitSizes.sizeB,
        });
    };
    solveNode(state.rootId, rootRect);
    return {
        rectByNodeId,
        paneRects,
        dividerBySplitId,
    };
}
export function splitPane(state, paneId, direction, placement) {
    return splitPaneInternal(state, paneId, direction, placement).state;
}
export function resizeSplit(state, splitId, deltaPx, containerRect) {
    const splitNode = state.nodes[splitId];
    if (!splitNode || splitNode.type !== 'split') {
        return state;
    }
    const layout = solveLayout(state, containerRect);
    const splitRect = layout.rectByNodeId[splitId];
    const childARect = layout.rectByNodeId[splitNode.childA];
    if (!splitRect || !childARect) {
        return state;
    }
    const childAConstraints = getSubtreeConstraints(state, splitNode.childA);
    const childBConstraints = getSubtreeConstraints(state, splitNode.childB);
    const minA = directionMinForNode(splitNode.direction, childAConstraints);
    const minB = directionMinForNode(splitNode.direction, childBConstraints);
    const axisSize = directionSizeForRect(splitNode.direction, splitRect);
    const available = Math.max(0, axisSize - splitNode.gap);
    const currentA = splitNode.direction === 'col' ? childARect.w : childARect.h;
    const requestedA = currentA + deltaPx;
    let nextA = requestedA;
    if (available > 0 && minA + minB <= available) {
        const lower = minA;
        const upper = available - minB;
        const clamped = clamp(requestedA, lower, upper);
        const snapped = snapAxisSize(clamped, lower, upper, available);
        nextA = clamp(snapped, lower, upper);
    }
    else {
        nextA = available / 2;
    }
    const nextRatio = available > 0 ? clamp(nextA / available, 0, 1) : splitNode.ratio;
    return {
        ...state,
        nodes: {
            ...state.nodes,
            [splitId]: {
                ...splitNode,
                ratio: nextRatio,
            },
        },
    };
}
export function setPaneContent(state, paneId, content, constraintsFromContent) {
    const node = state.nodes[paneId];
    if (!node || node.type !== 'pane') {
        return state;
    }
    const nextConstraints = content === null
        ? emptyPaneConstraints()
        : normalizeConstraints(constraintsFromContent ?? node.constraints);
    return {
        ...state,
        nodes: {
            ...state.nodes,
            [paneId]: {
                ...node,
                content,
                constraints: nextConstraints,
            },
        },
    };
}
export function removeContent(state, paneId) {
    return setPaneContent(state, paneId, null, emptyPaneConstraints());
}
export function moveContent(state, fromPaneId, toPaneId, dropZone) {
    if (fromPaneId === toPaneId) {
        return state;
    }
    const fromPane = state.nodes[fromPaneId];
    const toPane = state.nodes[toPaneId];
    if (!fromPane || !toPane || fromPane.type !== 'pane' || toPane.type !== 'pane') {
        return state;
    }
    if (fromPane.content === null) {
        return state;
    }
    if (dropZone === 'center') {
        const replaced = setPaneContent(state, toPaneId, fromPane.content, fromPane.constraints);
        return removeContent(replaced, fromPaneId);
    }
    const direction = dropZone === 'left' || dropZone === 'right' ? 'col' : 'row';
    const placement = dropZone === 'left' || dropZone === 'top' ? 'keepB' : 'keepA';
    const splitResult = splitPaneInternal(state, toPaneId, direction, placement);
    if (!splitResult.splitId) {
        return state;
    }
    const targetPaneId = (dropZone === 'left' || dropZone === 'top')
        ? splitResult.paneAId
        : splitResult.paneBId;
    const withMovedContent = setPaneContent(splitResult.state, targetPaneId, fromPane.content, fromPane.constraints);
    return removeContent(withMovedContent, fromPaneId);
}
export function collapse(state, nodeId) {
    const node = state.nodes[nodeId];
    if (!node) {
        return state;
    }
    if (node.type === 'pane') {
        return closePane(state, nodeId);
    }
    const collapseResult = collapseSplitIfPossible(state, nodeId);
    if (!collapseResult.collapsed || !collapseResult.survivorId) {
        return state;
    }
    return collapseUpwards(collapseResult.state, collapseResult.survivorId);
}
export function closePane(state, paneId) {
    const withoutContent = removeContent(state, paneId);
    return collapseUpwards(withoutContent, paneId);
}
export function findPaneAtPoint(x, y, layoutRects) {
    const entries = Object.entries(layoutRects);
    if (entries.length === 0) {
        return null;
    }
    const containing = entries
        .filter(([, rect]) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h)
        .sort((a, b) => {
        const areaA = a[1].w * a[1].h;
        const areaB = b[1].w * b[1].h;
        if (areaA === areaB) {
            return a[0].localeCompare(b[0]);
        }
        return areaA - areaB;
    });
    return containing[0]?.[0] ?? null;
}
export function getDropZone(paneRect, pointer) {
    const minSide = Math.min(paneRect.w, paneRect.h);
    const edgeBand = clamp(minSide * DROP_ZONE_EDGE_RATIO, DROP_ZONE_MIN_EDGE_PX, DROP_ZONE_MAX_EDGE_PX);
    const candidates = [];
    if (pointer.x <= paneRect.x + edgeBand) {
        candidates.push({ zone: 'left', distance: Math.abs(pointer.x - paneRect.x) });
    }
    if (pointer.x >= paneRect.x + paneRect.w - edgeBand) {
        candidates.push({ zone: 'right', distance: Math.abs(pointer.x - (paneRect.x + paneRect.w)) });
    }
    if (pointer.y <= paneRect.y + edgeBand) {
        candidates.push({ zone: 'top', distance: Math.abs(pointer.y - paneRect.y) });
    }
    if (pointer.y >= paneRect.y + paneRect.h - edgeBand) {
        candidates.push({ zone: 'bottom', distance: Math.abs(pointer.y - (paneRect.y + paneRect.h)) });
    }
    if (candidates.length === 0) {
        return 'center';
    }
    candidates.sort((a, b) => {
        if (a.distance === b.distance) {
            return a.zone.localeCompare(b.zone);
        }
        return a.distance - b.distance;
    });
    return candidates[0].zone;
}
export function serialize(state) {
    return JSON.stringify({
        version: SPLIT_ENGINE_VERSION,
        rootId: state.rootId,
        nodes: state.nodes,
    });
}
export function deserialize(json) {
    try {
        const parsed = JSON.parse(json);
        const normalized = validateAndNormalizeState(parsed);
        return normalized ?? createSplitEngineState();
    }
    catch {
        return createSplitEngineState();
    }
}
