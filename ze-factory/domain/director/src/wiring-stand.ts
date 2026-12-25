import { serialLock } from '@better-effect/zf-model';
import { BASE_FETCH_WAITS_MS, standOnBase } from '@better-effect/zf-worktrees';
import { followOf } from './base-follow.ts';
import { keptFor } from './kept.ts';
import type { WiringContext } from './loop-context.ts';
import { steadyFor } from './steady-git.ts';
import type { Steps } from './steps.ts';
import { ignoredChange, watchedPaths } from './watched-paths.ts';

const fetchLockFor = Object.freeze(keptFor(serialLock));

export function standStepOf(
  c: WiringContext,
  fetchWaitsMs: readonly number[] = BASE_FETCH_WAITS_MS,
): Steps['standOnBase'] {
  const fetchLock = fetchLockFor(c.memory);
  return (input) =>
    standOnBase(steadyFor(c.git, c.plan.config.faults, c.deps.log), {
      mainClone: c.plan.mainClone,
      baseRef: c.plan.flags.baseRef,
      startSha: input.startSha,
      selfPaths: c.plan.config.selfPaths,
      lock: c.lock,
      fetchLock,
      fetchWaitsMs,
      ...followOf(c, watchedPaths(c.plan.config), (path) => ignoredChange(c.plan.config, path)),
    });
}
