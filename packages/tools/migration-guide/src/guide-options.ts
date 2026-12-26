import { notImplemented } from '@better-effect/kernel';
import type { GuideSources } from './render-guide-input.ts';

export interface GuidePaths extends GuideSources {
  readonly guide: string;
  readonly llms: string;
}

export interface GuideOptions {
  readonly paths: GuidePaths;
  readonly write: boolean;
}

export const parseGuideOptions: (args: readonly string[]) => GuideOptions | undefined =
  notImplemented;
