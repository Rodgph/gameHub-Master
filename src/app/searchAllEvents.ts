import type { ModuleMode, ModuleType } from './domain/moduleTypes';

export const SEARCH_ALL_COMMAND_EVENT = 'gamehub:search-all-command';

export interface SearchAllProfileSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface SearchAllAddModuleCommand {
  type: 'add-module';
  moduleType: ModuleType;
  mode: ModuleMode;
}

export interface SearchAllOpenFeedProfileCommand {
  type: 'open-feed-profile';
  profile: SearchAllProfileSummary;
}

export type SearchAllCommand = SearchAllAddModuleCommand | SearchAllOpenFeedProfileCommand;

export function emitSearchAllCommand(command: SearchAllCommand): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<SearchAllCommand>(SEARCH_ALL_COMMAND_EVENT, {
      detail: command,
    }),
  );
}

export function listenSearchAllCommand(handler: (command: SearchAllCommand) => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const listener: EventListener = (event) => {
    if (!(event instanceof CustomEvent)) {
      return;
    }

    const detail = event.detail as SearchAllCommand | undefined;
    if (!detail || typeof detail !== 'object' || typeof detail.type !== 'string') {
      return;
    }

    handler(detail);
  };

  window.addEventListener(SEARCH_ALL_COMMAND_EVENT, listener);
  return () => {
    window.removeEventListener(SEARCH_ALL_COMMAND_EVENT, listener);
  };
}
