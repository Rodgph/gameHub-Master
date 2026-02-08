import type { ModuleInstance, WidgetBounds } from './domain/workspace';

export const WIDGET_READY_EVENT = 'gamehub:widget-ready';
export const WIDGET_STATE_EVENT = 'gamehub:widget-state';
export const WIDGET_ACTION_EVENT = 'gamehub:widget-action';
export const WIDGET_BOUNDS_EVENT = 'gamehub:widget-bounds';

export interface WidgetReadyPayload {
  instanceId: string;
  windowLabel: string;
}

export interface WidgetStatePayload {
  instanceId: string;
  instance: ModuleInstance | null;
}

export type WidgetActionPayload =
  | {
      instanceId: string;
      action: 'to-dock';
    }
  | {
      instanceId: string;
      action: 'remove';
    }
  | {
      instanceId: string;
      action: 'config';
      patch: Record<string, unknown>;
    };

export interface WidgetBoundsPayload {
  instanceId: string;
  bounds: WidgetBounds;
}
