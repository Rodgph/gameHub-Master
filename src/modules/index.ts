import type { JSX } from 'react';
import type { ModuleType } from '../app/domain/moduleTypes';
import { BrowserModule } from './browser/BrowserModule';
import { ChatModule } from './chat/ChatModule';
import { ControlsModule } from './controls/ControlsModule';
import { FavoriteModule } from './favorite/FavoriteModule';
import { FeedModule } from './feed/FeedModule';
import { FilmsModule } from './films/FilmsModule';
import { LivestreamModule } from './livestream/LivestreamModule';
import { MusicModule } from './music/MusicModule';
import { NavModule } from './nav/NavModule';
import type { ModuleComponentProps } from './types';
import { VideosModule } from './videos/VideosModule';

export type ModuleComponent = (props: ModuleComponentProps) => JSX.Element;

export const moduleComponents: Record<ModuleType, ModuleComponent> = {
  chat: ChatModule,
  feed: FeedModule,
  music: MusicModule,
  livestream: LivestreamModule,
  videos: VideosModule,
  films: FilmsModule,
  browser: BrowserModule,
  favorite: FavoriteModule,
  controls: ControlsModule,
  nav: NavModule,
};
