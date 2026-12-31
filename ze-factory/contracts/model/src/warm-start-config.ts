import type { HarnessID } from './model.ts';

export interface WarmStartConfig {
  readonly enabled: boolean;
  readonly harnesses: readonly HarnessID[];
  readonly reviewTrees?: boolean;
}

export const DEFAULT_WARM_START: WarmStartConfig = Object.freeze({
  enabled: false,
  harnesses: Object.freeze([]),
});
