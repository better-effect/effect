import type { Op } from '@better-effect/kernel';
import type { PrepareTimes } from '@better-effect/zf-worktrees';

export interface BackgroundPlace {
  readonly login: () => string;
  readonly machine: () => string;
  readonly root: string;
  readonly mainClone: string;
  readonly nxCacheFolder: string;
  readonly times: PrepareTimes | undefined;
  readonly freeBytes: () => Op<number | undefined>;
  readonly runDirOf: (mark: string) => string;
}
