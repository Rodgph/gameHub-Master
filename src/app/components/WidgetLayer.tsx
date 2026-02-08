import clsx from 'clsx';
import { type MouseEvent, useMemo, useState } from 'react';
import { Rnd, type DraggableData } from 'react-rnd';
import { getModuleTypeDefinition } from '../domain/moduleTypes';
import type { ModuleInstance, WidgetBounds } from '../domain/workspace';
import { snapWidgetRect } from '../utils/snap';
import ModuleFrame from './ModuleFrame';
import ModuleRenderer from './ModuleRenderer';
import styles from './WidgetLayer.module.css';

interface WidgetLayerProps {
  instances: ModuleInstance[];
  viewport: { width: number; height: number };
  onContextMenu: (event: MouseEvent, instanceId?: string) => void;
  onConfigChange: (instanceId: string, patch: Record<string, unknown>) => void;
  onUpdateWidgetBounds: (instanceId: string, bounds: WidgetBounds) => void;
  onRequestDock: (instanceId: string) => void;
  isPointInsideDock: (point: { x: number; y: number }) => boolean;
  onPreviewDockMatch: (isMatching: boolean) => void;
}

function readNodeSize(data: DraggableData, fallback: WidgetBounds): { width: number; height: number } {
  const width = data.node.offsetWidth || fallback.width;
  const height = data.node.offsetHeight || fallback.height;

  return {
    width,
    height,
  };
}

export default function WidgetLayer({
  instances,
  viewport,
  onContextMenu,
  onConfigChange,
  onUpdateWidgetBounds,
  onRequestDock,
  isPointInsideDock,
  onPreviewDockMatch,
}: WidgetLayerProps) {
  const [draggingWidgetId, setDraggingWidgetId] = useState<string | null>(null);
  const [focusedWidgetId, setFocusedWidgetId] = useState<string | null>(null);

  const orderedWidgets = useMemo(() => {
    return [...instances].sort((a, b) => a.createdAt - b.createdAt);
  }, [instances]);

  return (
    <div className={styles.layer}>
      {orderedWidgets.map((instance, index) => {
        const definition = getModuleTypeDefinition(instance.type);
        const siblings = orderedWidgets
          .filter((widget) => widget.id !== instance.id)
          .map((widget) => widget.widgetBounds);

        return (
          <Rnd
            key={instance.id}
            bounds="parent"
            dragHandleClassName="widget-drag-handle"
            minWidth={definition.widgetMinWidth}
            minHeight={definition.widgetMinHeight}
            maxWidth={definition.widgetMaxWidth}
            maxHeight={definition.widgetMaxHeight}
            size={{
              width: instance.widgetBounds.width,
              height: instance.widgetBounds.height,
            }}
            position={{
              x: instance.widgetBounds.x,
              y: instance.widgetBounds.y,
            }}
            className={clsx(
              styles.widgetWindow,
              definition.widgetBehavior === 'pip' && styles.widgetWindowPip,
            )}
            style={{
              zIndex: draggingWidgetId === instance.id ? 1200 : focusedWidgetId === instance.id ? 900 : 320 + index,
            }}
            onMouseDown={() => setFocusedWidgetId(instance.id)}
            onDragStart={() => {
              setDraggingWidgetId(instance.id);
              setFocusedWidgetId(instance.id);
            }}
            onDrag={(event, data) => {
              event.preventDefault();
              const size = readNodeSize(data, instance.widgetBounds);
              const center = {
                x: data.x + size.width / 2,
                y: data.y + Math.min(size.height / 2, 140),
              };
              onPreviewDockMatch(isPointInsideDock(center));
            }}
            onDragStop={(_, data) => {
              setDraggingWidgetId(null);

              const size = readNodeSize(data, instance.widgetBounds);
              const center = {
                x: data.x + size.width / 2,
                y: data.y + Math.min(size.height / 2, 140),
              };

              onPreviewDockMatch(false);
              if (isPointInsideDock(center)) {
                onRequestDock(instance.id);
                return;
              }

              const snapped = snapWidgetRect(
                {
                  x: data.x,
                  y: data.y,
                  width: size.width,
                  height: size.height,
                },
                viewport,
                siblings,
              );

              onUpdateWidgetBounds(instance.id, snapped);
            }}
            onResizeStop={(_, _direction, ref, _delta, position) => {
              const width = Number.parseFloat(ref.style.width);
              const height = Number.parseFloat(ref.style.height);

              const snapped = snapWidgetRect(
                {
                  x: position.x,
                  y: position.y,
                  width,
                  height,
                },
                viewport,
                siblings,
              );

              onUpdateWidgetBounds(instance.id, snapped);
            }}
          >
            <div className={styles.widgetInner}>
              <ModuleFrame
                instanceId={instance.id}
                moduleType={instance.type}
                title={instance.title}
                mode="widget"
                onContextMenu={onContextMenu}
                className={styles.widgetFrame}
              >
                <ModuleRenderer
                  instance={instance}
                  mode="widget"
                  onConfigChange={(patch) => onConfigChange(instance.id, patch)}
                />
              </ModuleFrame>
            </div>
          </Rnd>
        );
      })}
    </div>
  );
}
