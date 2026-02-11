import {
  getDefaultWidgetBounds,
  getModuleTypeDefinition,
  type ModuleMode,
  MODULE_TYPES,
  type ModuleType,
} from './moduleTypes';
import { hydrateLayoutTree, type LayoutNode } from './layoutTree';

export interface WidgetBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ModuleInstance {
  id: string;
  type: ModuleType;
  title: string;
  mode: ModuleMode;
  dockOrder: number;
  widgetBounds: WidgetBounds;
  isClosed: boolean;
  config: Record<string, unknown>;
  createdAt: number;
}

export interface NavCompactEntry {
  instanceId: string;
  moduleType: ModuleType;
  title: string;
  shortLabel: string;
}

export interface WorkspaceState {
  version: number;
  instances: ModuleInstance[];
  counters: Record<ModuleType, number>;
  dockLayout: LayoutNode | null;
}

const WORKSPACE_VERSION = 3;
const NAV_COMPACT_PREVIEW_INITIAL_WIDTH = 400;
const NAV_COMPACT_PREVIEW_MIN_WIDTH = 30;
const NAV_COMPACT_INDICATOR_INITIAL_HEIGHT = 400;
const NAV_COMPACT_INDICATOR_MIN_HEIGHT = 30;

function createCounterMap(): Record<ModuleType, number> {
  return MODULE_TYPES.reduce<Record<ModuleType, number>>((acc, type) => {
    acc[type] = 0;
    return acc;
  }, {} as Record<ModuleType, number>);
}

function buildInstanceTitle(type: ModuleType): string {
  return getModuleTypeDefinition(type).title;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampWidgetWidth(type: ModuleType, width: number): number {
  const definition = getModuleTypeDefinition(type);
  const minConstrained = Math.max(definition.widgetMinWidth, width);

  if (definition.widgetMaxWidth === undefined) {
    return minConstrained;
  }

  return Math.min(definition.widgetMaxWidth, minConstrained);
}

function clampWidgetHeight(type: ModuleType, height: number): number {
  const definition = getModuleTypeDefinition(type);
  const minConstrained = Math.max(definition.widgetMinHeight, height);

  if (definition.widgetMaxHeight === undefined) {
    return minConstrained;
  }

  return Math.min(definition.widgetMaxHeight, minConstrained);
}

function arrayMove<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function normalizeDockOrder(instances: ModuleInstance[]): ModuleInstance[] {
  const orderedDockIds = instances
    .filter((instance) => instance.mode === 'dock' && !instance.isClosed)
    .sort((a, b) => a.dockOrder - b.dockOrder)
    .map((instance) => instance.id);

  const orderById = new Map<string, number>();
  orderedDockIds.forEach((id, index) => {
    orderById.set(id, index);
  });

  return instances.map((instance) => {
    const nextOrder = orderById.get(instance.id);
    if (nextOrder === undefined) {
      return instance;
    }

    return {
      ...instance,
      dockOrder: nextOrder,
    };
  });
}

function applyDockOrder(
  state: WorkspaceState,
  orderedDockIds: string[],
  forceDockId?: string,
): WorkspaceState {
  const orderById = new Map<string, number>();
  orderedDockIds.forEach((id, index) => {
    orderById.set(id, index);
  });

  const nextInstances: ModuleInstance[] = state.instances.map((instance) => {
    const forced = forceDockId !== undefined && instance.id === forceDockId;
    const targetOrder = orderById.get(instance.id);

    if (!forced && targetOrder === undefined) {
      return instance;
    }

    if (forced && targetOrder === undefined) {
      return {
        ...instance,
        mode: 'dock',
        isClosed: false,
        dockOrder: orderedDockIds.length,
      };
    }

    return {
      ...instance,
      mode: forced ? 'dock' : instance.mode,
      isClosed: forced ? false : instance.isClosed,
      dockOrder: targetOrder ?? instance.dockOrder,
    };
  });

  return {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };
}

function getDockIds(state: WorkspaceState): string[] {
  return state.instances
    .filter((instance) => instance.mode === 'dock' && !instance.isClosed)
    .sort((a, b) => a.dockOrder - b.dockOrder)
    .map((instance) => instance.id);
}

export function createEmptyWorkspace(): WorkspaceState {
  return {
    version: WORKSPACE_VERSION,
    instances: [],
    counters: createCounterMap(),
    dockLayout: null,
  };
}

export interface CreateModuleOptions {
  mode?: ModuleMode;
  widgetBounds?: Partial<WidgetBounds>;
  config?: Record<string, unknown>;
  isClosed?: boolean;
}

export function createModuleInstance(
  state: WorkspaceState,
  type: ModuleType,
  options: CreateModuleOptions = {},
): WorkspaceState {
  const sequence = state.counters[type] + 1;
  const mode = options.mode ?? 'dock';
  const defaultBounds = getDefaultWidgetBounds(type, sequence);

  const nextInstance: ModuleInstance = {
    id: `${type}-${sequence}`,
    type,
    title: buildInstanceTitle(type),
    mode,
    dockOrder: Number.MAX_SAFE_INTEGER,
    widgetBounds: {
      x: options.widgetBounds?.x ?? defaultBounds.x,
      y: options.widgetBounds?.y ?? defaultBounds.y,
      width: clampWidgetWidth(type, options.widgetBounds?.width ?? defaultBounds.width),
      height: clampWidgetHeight(type, options.widgetBounds?.height ?? defaultBounds.height),
    },
    isClosed: options.isClosed ?? false,
    config: options.config ?? {},
    createdAt: Date.now(),
  };

  const nextState: WorkspaceState = {
    ...state,
    counters: {
      ...state.counters,
      [type]: sequence,
    },
    instances: [...state.instances, nextInstance],
  };

  return {
    ...nextState,
    instances: normalizeDockOrder(nextState.instances),
  };
}

export function createDefaultWorkspace(): WorkspaceState {
  let state = createEmptyWorkspace();

  state = createModuleInstance(state, 'chat', { mode: 'dock' });
  state = createModuleInstance(state, 'favorite', { mode: 'dock' });
  state = createModuleInstance(state, 'videos', {
    mode: 'widget',
    config: { activeVideo: 'Daily highlights' },
  });

  return state;
}

export function closeModuleInstance(state: WorkspaceState, instanceId: string): WorkspaceState {
  return {
    ...state,
    instances: normalizeDockOrder(
      state.instances.map((instance) =>
        instance.id === instanceId
          ? {
              ...instance,
              isClosed: true,
            }
          : instance,
      ),
    ),
  };
}

export function reopenModuleInstance(state: WorkspaceState, instanceId: string): WorkspaceState {
  const nextInstances = state.instances.map((instance) => {
    if (instance.id !== instanceId) {
      return instance;
    }

    if (instance.mode === 'dock') {
      return {
        ...instance,
        isClosed: false,
        dockOrder: Number.MAX_SAFE_INTEGER,
      };
    }

    return {
      ...instance,
      isClosed: false,
    };
  });

  return {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };
}

export function removeModuleInstance(state: WorkspaceState, instanceId: string): WorkspaceState {
  const nextInstances = state.instances
    .filter((instance) => instance.id !== instanceId)
    .map((instance) => {
      if (instance.type !== 'nav') {
        return instance;
      }

      const currentCompactEntries = readNavCompactEntries(instance.config.compactModules);
      const compact = currentCompactEntries.filter((entry) => entry.instanceId !== instanceId);

      if (compact.length === currentCompactEntries.length) {
        return instance;
      }

      const currentWidths = readNavCompactWidths(instance.config.compactWidths);
      const nextWidths: Record<string, number> = {};
      Object.entries(currentWidths).forEach(([key, value]) => {
        if (key === instanceId) {
          return;
        }
        nextWidths[key] = value;
      });
      const currentHeights = readNavCompactHeights(instance.config.compactHeights);
      const nextHeights: Record<string, number> = {};
      Object.entries(currentHeights).forEach(([key, value]) => {
        if (key === instanceId) {
          return;
        }
        nextHeights[key] = value;
      });
      const currentCompactModuleConfigs = readNavCompactModuleConfigs(instance.config.compactModuleConfigs);
      const nextCompactModuleConfigs: Record<string, Record<string, unknown>> = {};
      Object.entries(currentCompactModuleConfigs).forEach(([key, value]) => {
        if (key === instanceId) {
          return;
        }
        nextCompactModuleConfigs[key] = value;
      });

      const currentActiveId = typeof instance.config.compactActiveId === 'string'
        ? instance.config.compactActiveId
        : null;
      const nextActiveId = currentActiveId === instanceId
        ? (compact[0]?.instanceId ?? null)
        : currentActiveId;

      return {
        ...instance,
        config: {
          ...instance.config,
          compactModules: compact,
          compactWidths: nextWidths,
          compactHeights: nextHeights,
          compactModuleConfigs: nextCompactModuleConfigs,
          compactActiveId: nextActiveId,
        },
      };
    });

  return {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };
}

export function updateModuleConfig(
  state: WorkspaceState,
  instanceId: string,
  patch: Record<string, unknown>,
): WorkspaceState {
  return {
    ...state,
    instances: state.instances.map((instance) =>
      instance.id === instanceId
        ? {
            ...instance,
            config: {
              ...instance.config,
              ...patch,
            },
          }
        : instance,
    ),
  };
}

export function updateWidgetBounds(
  state: WorkspaceState,
  instanceId: string,
  bounds: WidgetBounds,
): WorkspaceState {
  return {
    ...state,
    instances: state.instances.map((instance) =>
      instance.id === instanceId
        ? (() => {
            return {
              ...instance,
              widgetBounds: {
                x: bounds.x,
                y: bounds.y,
                width: clampWidgetWidth(instance.type, bounds.width),
                height: clampWidgetHeight(instance.type, bounds.height),
              },
            };
          })()
        : instance,
    ),
  };
}

export interface SetModeOptions {
  widgetBounds?: WidgetBounds;
}

export function setModuleMode(
  state: WorkspaceState,
  instanceId: string,
  mode: ModuleMode,
  options: SetModeOptions = {},
): WorkspaceState {
  const nextInstances: ModuleInstance[] = state.instances.map((instance) => {
    if (instance.id !== instanceId) {
      return instance;
    }

    if (mode === 'dock') {
      return {
        ...instance,
        mode: 'dock',
        dockOrder: Number.MAX_SAFE_INTEGER,
        isClosed: false,
      };
    }

    return {
      ...instance,
      mode: 'widget',
      widgetBounds: (() => {
        const source = options.widgetBounds ?? instance.widgetBounds;
        return {
          x: source.x,
          y: source.y,
          width: clampWidgetWidth(instance.type, source.width),
          height: clampWidgetHeight(instance.type, source.height),
        };
      })(),
      isClosed: false,
    };
  });

  return {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };
}

export function moveDockModuleInstance(
  state: WorkspaceState,
  instanceId: string,
  targetIndex?: number,
): WorkspaceState {
  const orderedDockIds = getDockIds(state).filter((id) => id !== instanceId);
  const insertionIndex = targetIndex === undefined
    ? orderedDockIds.length
    : clamp(targetIndex, 0, orderedDockIds.length);

  orderedDockIds.splice(insertionIndex, 0, instanceId);

  return applyDockOrder(state, orderedDockIds, instanceId);
}

export function reorderDockModuleInstance(
  state: WorkspaceState,
  activeInstanceId: string,
  overInstanceId: string,
): WorkspaceState {
  const orderedDockIds = getDockIds(state);
  const fromIndex = orderedDockIds.indexOf(activeInstanceId);
  const toIndex = orderedDockIds.indexOf(overInstanceId);

  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return state;
  }

  const reordered = arrayMove(orderedDockIds, fromIndex, toIndex);
  return applyDockOrder(state, reordered);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function coerceModuleType(value: unknown): ModuleType | null {
  return MODULE_TYPES.find((type) => type === value) ?? null;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function buildNavCompactLabel(title: string): string {
  const cleaned = title.trim();
  if (!cleaned) {
    return '?';
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  return cleaned.slice(0, 2).toUpperCase();
}

function readNavCompactWidths(value: unknown): Record<string, number> {
  if (!isObject(value)) {
    return {};
  }

  const widths: Record<string, number> = {};
  Object.entries(value).forEach(([instanceId, width]) => {
    if (typeof width !== 'number' || !Number.isFinite(width)) {
      return;
    }

    widths[instanceId] = Math.max(NAV_COMPACT_PREVIEW_MIN_WIDTH, Math.round(width));
  });

  return widths;
}

function readNavCompactHeights(value: unknown): Record<string, number> {
  if (!isObject(value)) {
    return {};
  }

  const heights: Record<string, number> = {};
  Object.entries(value).forEach(([instanceId, height]) => {
    if (typeof height !== 'number' || !Number.isFinite(height)) {
      return;
    }

    heights[instanceId] = Math.max(NAV_COMPACT_INDICATOR_MIN_HEIGHT, Math.round(height));
  });

  return heights;
}

function readNavCompactModuleConfigs(value: unknown): Record<string, Record<string, unknown>> {
  if (!isObject(value)) {
    return {};
  }

  const configs: Record<string, Record<string, unknown>> = {};
  Object.entries(value).forEach(([instanceId, config]) => {
    if (!isObject(config)) {
      return;
    }
    configs[instanceId] = { ...config };
  });

  return configs;
}

function readNavCompactEntries(value: unknown): NavCompactEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const entries: NavCompactEntry[] = [];
  for (const item of value) {
    if (!isObject(item)) {
      continue;
    }

    const moduleType = coerceModuleType(item.moduleType);
    if (
      !moduleType
      || typeof item.instanceId !== 'string'
      || typeof item.title !== 'string'
      || typeof item.shortLabel !== 'string'
    ) {
      continue;
    }

    entries.push({
      instanceId: item.instanceId,
      moduleType,
      title: item.title,
      shortLabel: item.shortLabel,
    });
  }

  return entries;
}

export function dockModuleIntoNav(
  state: WorkspaceState,
  activeInstanceId: string,
  navInstanceId: string,
): WorkspaceState {
  if (activeInstanceId === navInstanceId) {
    return state;
  }

  const activeInstance = state.instances.find((instance) => instance.id === activeInstanceId);
  const navInstance = state.instances.find((instance) => instance.id === navInstanceId);

  if (
    !activeInstance
    || !navInstance
    || activeInstance.type === 'nav'
    || navInstance.type !== 'nav'
    || activeInstance.mode !== 'dock'
    || navInstance.mode !== 'dock'
    || activeInstance.isClosed
    || navInstance.isClosed
  ) {
    return state;
  }

  const currentCompact = readNavCompactEntries(navInstance.config.compactModules);
  const currentWidths = readNavCompactWidths(navInstance.config.compactWidths);
  const currentHeights = readNavCompactHeights(navInstance.config.compactHeights);
  const currentCompactModuleConfigs = readNavCompactModuleConfigs(navInstance.config.compactModuleConfigs);
  const alreadyExists = currentCompact.some((entry) => entry.instanceId === activeInstance.id);
  const nextCompact = alreadyExists
    ? currentCompact
    : [
        ...currentCompact,
        {
          instanceId: activeInstance.id,
          moduleType: activeInstance.type,
          title: activeInstance.title,
          shortLabel: buildNavCompactLabel(activeInstance.title),
        },
      ];
  const nextWidths = {
    ...currentWidths,
    [activeInstance.id]: currentWidths[activeInstance.id] ?? NAV_COMPACT_PREVIEW_INITIAL_WIDTH,
  };
  const nextHeights = {
    ...currentHeights,
    [activeInstance.id]: currentHeights[activeInstance.id] ?? NAV_COMPACT_INDICATOR_INITIAL_HEIGHT,
  };
  const nextCompactModuleConfigs = alreadyExists
    ? currentCompactModuleConfigs
    : {
        ...currentCompactModuleConfigs,
        [activeInstance.id]: { ...activeInstance.config },
      };

  const nextInstances: ModuleInstance[] = [];
  for (const instance of state.instances) {
    if (instance.id === navInstance.id) {
      nextInstances.push({
        ...instance,
        config: {
          ...instance.config,
          compactModules: nextCompact,
          compactWidths: nextWidths,
          compactHeights: nextHeights,
          compactModuleConfigs: nextCompactModuleConfigs,
          compactActiveId: activeInstance.id,
        },
      });
      continue;
    }

    if (instance.id === activeInstance.id) {
      nextInstances.push({
        ...instance,
        mode: 'dock',
        isClosed: true,
        dockOrder: Number.MAX_SAFE_INTEGER,
      });
      continue;
    }

    nextInstances.push(instance);
  }

  return {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };
}

export function restoreModuleFromNav(
  state: WorkspaceState,
  navInstanceId: string,
  compactInstanceId: string,
  targetDockIndex?: number,
): WorkspaceState {
  const navInstance = state.instances.find((instance) => instance.id === navInstanceId);
  if (!navInstance || navInstance.type !== 'nav') {
    return state;
  }

  const compactEntries = readNavCompactEntries(navInstance.config.compactModules);
  const targetEntry = compactEntries.find((entry) => entry.instanceId === compactInstanceId);
  if (!targetEntry) {
    return state;
  }

  const nextCompactEntries = compactEntries.filter((entry) => entry.instanceId !== compactInstanceId);
  const compactWidths = readNavCompactWidths(navInstance.config.compactWidths);
  const compactHeights = readNavCompactHeights(navInstance.config.compactHeights);
  const compactModuleConfigs = readNavCompactModuleConfigs(navInstance.config.compactModuleConfigs);
  const restoredCompactConfig = compactModuleConfigs[compactInstanceId] ?? {};
  const nextCompactWidths: Record<string, number> = {};
  Object.entries(compactWidths).forEach(([instanceId, width]) => {
    if (instanceId === compactInstanceId) {
      return;
    }
    nextCompactWidths[instanceId] = width;
  });
  const nextCompactHeights: Record<string, number> = {};
  Object.entries(compactHeights).forEach(([instanceId, height]) => {
    if (instanceId === compactInstanceId) {
      return;
    }
    nextCompactHeights[instanceId] = height;
  });
  const nextCompactModuleConfigs: Record<string, Record<string, unknown>> = {};
  Object.entries(compactModuleConfigs).forEach(([instanceId, config]) => {
    if (instanceId === compactInstanceId) {
      return;
    }
    nextCompactModuleConfigs[instanceId] = config;
  });
  let restoredExisting = false;
  let restoredInstanceId = compactInstanceId;

  const nextInstances: ModuleInstance[] = state.instances.map((instance) => {
    if (instance.id === navInstanceId) {
      const currentActiveId = typeof instance.config.compactActiveId === 'string'
        ? instance.config.compactActiveId
        : null;
      const nextActiveId = currentActiveId === compactInstanceId
        ? (nextCompactEntries[0]?.instanceId ?? null)
        : currentActiveId;

      return {
        ...instance,
        config: {
          ...instance.config,
          compactModules: nextCompactEntries,
          compactWidths: nextCompactWidths,
          compactHeights: nextCompactHeights,
          compactModuleConfigs: nextCompactModuleConfigs,
          compactActiveId: nextActiveId,
        },
      };
    }

    if (instance.id === compactInstanceId) {
      restoredExisting = true;
      return {
        ...instance,
        mode: 'dock',
        isClosed: false,
        dockOrder: Number.MAX_SAFE_INTEGER,
        config: {
          ...instance.config,
          ...restoredCompactConfig,
          dockWidthMode: 'auto',
        },
      };
    }

    return instance;
  });

  let nextState: WorkspaceState = {
    ...state,
    instances: normalizeDockOrder(nextInstances),
  };

  if (!restoredExisting) {
    nextState = createModuleInstance(nextState, targetEntry.moduleType, {
      mode: 'dock',
      config: restoredCompactConfig,
    });
    restoredInstanceId = `${targetEntry.moduleType}-${nextState.counters[targetEntry.moduleType]}`;
  }

  if (targetDockIndex !== undefined) {
    nextState = moveDockModuleInstance(nextState, restoredInstanceId, targetDockIndex);
  }

  return nextState;
}

export function hydrateWorkspaceState(input: unknown): WorkspaceState | null {
  if (!isObject(input)) {
    return null;
  }

  const rawInstances = input.instances;
  const rawCounters = input.counters;

  if (!Array.isArray(rawInstances) || !isObject(rawCounters)) {
    return null;
  }

  const counters = createCounterMap();
  MODULE_TYPES.forEach((type) => {
    const counterValue = rawCounters[type];
    counters[type] = typeof counterValue === 'number' && Number.isFinite(counterValue) ? counterValue : 0;
  });

  const instances: ModuleInstance[] = [];
  for (const entry of rawInstances) {
    if (!isObject(entry)) {
      continue;
    }

    const type = coerceModuleType(entry.type);
    if (!type || typeof entry.id !== 'string') {
      continue;
    }

    const mode: ModuleMode = entry.mode === 'widget' ? 'widget' : 'dock';

    const defaultBounds = getDefaultWidgetBounds(type, counters[type] + 1);
    const boundsSource = isObject(entry.widgetBounds) ? entry.widgetBounds : {};

    instances.push({
      id: entry.id,
      type,
      title: buildInstanceTitle(type),
      mode,
      dockOrder: readNumber(entry.dockOrder, Number.MAX_SAFE_INTEGER),
      widgetBounds: {
        x: readNumber(boundsSource.x, defaultBounds.x),
        y: readNumber(boundsSource.y, defaultBounds.y),
        width: clampWidgetWidth(type, readNumber(boundsSource.width, defaultBounds.width)),
        height: clampWidgetHeight(type, readNumber(boundsSource.height, defaultBounds.height)),
      },
      isClosed: entry.isClosed === true,
      config: isObject(entry.config) ? entry.config : {},
      createdAt: readNumber(entry.createdAt, Date.now()),
    });
  }

  return {
    version: WORKSPACE_VERSION,
    counters,
    instances: normalizeDockOrder(instances),
    dockLayout: hydrateLayoutTree(input.dockLayout),
  };
}

export function getOpenDockInstances(state: WorkspaceState): ModuleInstance[] {
  return state.instances
    .filter((instance) => instance.mode === 'dock' && !instance.isClosed)
    .sort((a, b) => a.dockOrder - b.dockOrder);
}

export function getOpenWidgetInstances(state: WorkspaceState): ModuleInstance[] {
  return state.instances
    .filter((instance) => instance.mode === 'widget' && !instance.isClosed)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function getClosedInstances(state: WorkspaceState): ModuleInstance[] {
  return state.instances.filter((instance) => instance.isClosed);
}

export function resolveWidgetBoundsForType(
  instance: ModuleInstance,
  viewportWidth: number,
  viewportHeight: number,
  point?: { x: number; y: number },
): WidgetBounds {
  const width = clampWidgetWidth(instance.type, instance.widgetBounds.width);
  const height = clampWidgetHeight(instance.type, instance.widgetBounds.height);

  const rawX = point ? point.x - width / 2 : instance.widgetBounds.x;
  const rawY = point ? point.y - 28 : instance.widgetBounds.y;

  return {
    x: clamp(rawX, 0, Math.max(0, viewportWidth - width)),
    y: clamp(rawY, 0, Math.max(0, viewportHeight - height)),
    width,
    height,
  };
}
