export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

export function getWidgetWindowLabel(instanceId: string): string {
  return `widget:${instanceId}`;
}

export function getWidgetUrl(instanceId: string): string {
  const params = new URLSearchParams({
    view: 'widget',
    instanceId,
  });
  return `/?${params.toString()}`;
}

export function getWidgetInstanceIdFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const value = params.get('instanceId');
  return value && value.length > 0 ? value : null;
}

export function isWidgetViewFromSearch(search: string): boolean {
  console.log('[widgetRuntime] isWidgetViewFromSearch - search:', search);
  const params = new URLSearchParams(search);
  const view = params.get('view');
  console.log('[widgetRuntime] view param:', view);
  const result = view === 'widget';
  console.log('[widgetRuntime] result:', result);
  return result;
}
