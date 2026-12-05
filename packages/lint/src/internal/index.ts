import type { FlatConfigEntry } from '../presets.ts';

export interface RepoConfigs {
  readonly eslint: readonly FlatConfigEntry[];
  readonly rslint: readonly FlatConfigEntry[];
}

export const repoConfigs: RepoConfigs = Object.freeze({
  get eslint(): readonly FlatConfigEntry[] {
    throw notImplemented();
  },
  get rslint(): readonly FlatConfigEntry[] {
    throw notImplemented();
  },
});
