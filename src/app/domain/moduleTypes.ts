export const MODULE_TYPES = [
  'chat',
  'feed',
  'music',
  'livestream',
  'videos',
  'films',
  'browser',
  'favorite',
  'controls',
  'nav',
] as const;

export type ModuleType = (typeof MODULE_TYPES)[number];
export type ModuleMode = 'dock' | 'widget';
export type WidgetBehavior = 'standard' | 'pip';

export interface ModuleTypeDefinition {
  type: ModuleType;
  title: string;
  category: 'community' | 'media' | 'navigation';
  unlimited?: boolean;
  widgetBehavior: WidgetBehavior;
  widgetMinWidth: number;
  widgetMinHeight: number;
  widgetStartWidth: number;
  widgetStartHeight: number;
  widgetMaxWidth?: number;
  widgetMaxHeight?: number;
  dockMinWidth?: number;
  dockMinHeight?: number;
  alwaysOnTop?: boolean;
}

export const MODULE_TYPE_DEFINITIONS: Record<ModuleType, ModuleTypeDefinition> = {
  chat: {
    type: 'chat',
    title: 'Chat',
    category: 'community',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 600,
    widgetStartWidth: 520,
    widgetStartHeight: 660,
    dockMinWidth: 400,
    alwaysOnTop: true,
  },
  feed: {
    type: 'feed',
    title: 'Feed',
    category: 'community',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 600,
    widgetStartWidth: 540,
    widgetStartHeight: 640,
    dockMinWidth: 400,
    dockMinHeight: 350,
  },
  music: {
    type: 'music',
    title: 'Music',
    category: 'media',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 600,
    widgetStartWidth: 460,
    widgetStartHeight: 620,
    dockMinWidth: 400,
  },
  livestream: {
    type: 'livestream',
    title: 'Livestream',
    category: 'media',
    widgetBehavior: 'pip',
    widgetMinWidth: 360,
    widgetMinHeight: 220,
    widgetStartWidth: 420,
    widgetStartHeight: 250,
    dockMinWidth: 420,
    dockMinHeight: 350,
  },
  videos: {
    type: 'videos',
    title: 'Videos',
    category: 'media',
    widgetBehavior: 'pip',
    widgetMinWidth: 360,
    widgetMinHeight: 220,
    widgetStartWidth: 420,
    widgetStartHeight: 240,
    dockMinWidth: 400,
    dockMinHeight: 240,
  },
  films: {
    type: 'films',
    title: 'Films',
    category: 'media',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 600,
    widgetStartWidth: 520,
    widgetStartHeight: 640,
    dockMinWidth: 400,
  },
  browser: {
    type: 'browser',
    title: 'Browser',
    category: 'community',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 600,
    widgetStartWidth: 640,
    widgetStartHeight: 640,
    dockMinWidth: 400,
    dockMinHeight: 350,
  },
  favorite: {
    type: 'favorite',
    title: 'Favorite Games/Apps',
    category: 'media',
    widgetBehavior: 'standard',
    widgetMinWidth: 400,
    widgetMinHeight: 350,
    widgetStartWidth: 640,
    widgetStartHeight: 375,
    dockMinWidth: 420,
    dockMinHeight: 350,
    alwaysOnTop: false,
  },
  controls: {
    type: 'controls',
    title: 'App Controls',
    category: 'navigation',
    widgetBehavior: 'standard',
    widgetMinWidth: 30,
    widgetMinHeight: 90,
    widgetStartWidth: 30,
    widgetStartHeight: 120,
    widgetMaxWidth: 30,
    dockMinWidth: 30,
    dockMinHeight: 90,
  },
  nav: {
    type: 'nav',
    title: 'Nav',
    category: 'navigation',
    unlimited: true,
    widgetBehavior: 'standard',
    widgetMinWidth: 50,
    widgetMinHeight: 460,
    widgetStartWidth: 50,
    widgetStartHeight: 540,
    widgetMaxWidth: 50,
    dockMinWidth: 50,
  },
};

export function getModuleTypeDefinition(type: ModuleType): ModuleTypeDefinition {
  return MODULE_TYPE_DEFINITIONS[type];
}

export interface WidgetBoundsSeed {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getDefaultWidgetBounds(type: ModuleType, seed: number): WidgetBoundsSeed {
  const definition = MODULE_TYPE_DEFINITIONS[type];
  const offset = (seed % 7) * 24;
  return {
    x: 120 + offset,
    y: 84 + offset,
    width: definition.widgetStartWidth,
    height: definition.widgetStartHeight,
  };
}
