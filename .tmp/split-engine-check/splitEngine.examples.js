import { closePane, createSplitEngineState, deserialize, findPaneAtPoint, getDropZone, listPaneIds, moveContent, resizeSplit, serialize, setPaneContent, solveLayout, splitPane, } from './splitEngine';
function assertCondition(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}
function getPane(state, paneId) {
    const node = state.nodes[paneId];
    assertCondition(!!node && node.type === 'pane', `Pane esperado: ${paneId}`);
    if (!node || node.type !== 'pane') {
        throw new Error(`Pane esperado: ${paneId}`);
    }
    return node;
}
function getSplit(state, nodeId) {
    const node = state.nodes[nodeId];
    assertCondition(!!node && node.type === 'split', `Split esperado: ${nodeId}`);
    if (!node || node.type !== 'split') {
        throw new Error(`Split esperado: ${nodeId}`);
    }
    return node;
}
function moduleConstraints(minW, minH) {
    return {
        minW,
        minH,
        preferredW: minW,
        preferredH: minH,
    };
}
export function runSplitEngineExamples() {
    const steps = [];
    let state = createSplitEngineState();
    const [rootPaneId] = listPaneIds(state);
    assertCondition(!!rootPaneId, 'Root pane nao foi criado.');
    steps.push(`root pane: ${rootPaneId}`);
    state = setPaneContent(state, rootPaneId, { kind: 'module', moduleType: 'chat', instanceId: 'chat-1' }, moduleConstraints(400, 600));
    steps.push('conteudo inicial no root pane');
    state = splitPane(state, rootPaneId, 'col', 'keepA');
    const rootSplit = getSplit(state, state.rootId);
    assertCondition(rootSplit.direction === 'col', 'Split inicial deve ser col.');
    steps.push(`split col criado: ${rootSplit.id}`);
    const secondaryPaneId = rootSplit.childB;
    state = setPaneContent(state, secondaryPaneId, { kind: 'module', moduleType: 'music', instanceId: 'music-1' }, moduleConstraints(400, 600));
    steps.push(`conteudo music no pane ${secondaryPaneId}`);
    const containerRect = { x: 0, y: 0, w: 1200, h: 900 };
    const beforeResize = solveLayout(state, containerRect);
    const beforeAWidth = beforeResize.rectByNodeId[rootSplit.childA]?.w ?? 0;
    state = resizeSplit(state, rootSplit.id, -500, containerRect);
    const afterResize = solveLayout(state, containerRect);
    const afterAWidth = afterResize.rectByNodeId[rootSplit.childA]?.w ?? 0;
    assertCondition(afterAWidth >= 400, 'Resize violou minW do subtree A.');
    assertCondition(afterAWidth <= beforeAWidth, 'Resize com delta negativo deveria reduzir lado A.');
    steps.push('resize com constraints + snapping aplicado');
    const zone = getDropZone(afterResize.paneRects[rootSplit.childA], {
        x: afterResize.paneRects[rootSplit.childA].x + 4,
        y: afterResize.paneRects[rootSplit.childA].y + afterResize.paneRects[rootSplit.childA].h / 2,
    });
    assertCondition(zone === 'left', 'Drop zone esperado: left.');
    steps.push('drop zone calculado');
    state = moveContent(state, secondaryPaneId, rootSplit.childA, 'bottom');
    const nodeAfterMove = getSplit(state, rootSplit.childA);
    assertCondition(nodeAfterMove.direction === 'row', 'Move bottom deveria criar split row no destino.');
    assertCondition(getPane(state, secondaryPaneId).content === null, 'Pane origem deveria ficar vazio apos move.');
    steps.push('moveContent com split automatico (bottom -> row)');
    state = closePane(state, secondaryPaneId);
    assertCondition(state.nodes[state.rootId]?.type === 'split', 'Estado final deve manter raiz valida.');
    steps.push('closePane com colapso seguro');
    const finalLayout = solveLayout(state, containerRect);
    const firstPaneId = Object.keys(finalLayout.paneRects)[0];
    const firstPaneRect = finalLayout.paneRects[firstPaneId];
    const hitPane = findPaneAtPoint(firstPaneRect.x + 1, firstPaneRect.y + 1, finalLayout.paneRects);
    assertCondition(hitPane === firstPaneId, 'findPaneAtPoint retornou pane incorreto.');
    steps.push('findPaneAtPoint validado');
    const serialized = serialize(state);
    const restored = deserialize(serialized);
    const restoredSerialized = serialize(restored);
    assertCondition(restoredSerialized === serialized, 'serialize/deserialize nao manteve estado identico.');
    steps.push('serialize/deserialize validado');
    return {
        stepLog: steps,
        finalState: restored,
        serialized: restoredSerialized,
    };
}
