import { op } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import { standOnBase } from '@better-effect/zf-worktrees';
import { followOf } from './base-follow.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { ignoredChange, watchedPaths } from './watched-paths.ts';

export function standStepOf(c: WiringContext): Steps['standOnBase'] {
  const fetching = serialLock();
  return (input) =>
    op<{ errors: GitError }>('wiring-stand-on-base')(async (ctx) => {
      await ctx.use(fetching.run(c.git.fetch()));
      return ctx.use(
        c.lock.run(
          standOnBase(c.git, {
            mainClone: c.plan.mainClone,
            baseRef: c.plan.flags.baseRef,
            startSha: input.startSha,
            selfPaths: c.plan.config.selfPaths,
            fetched: true,
            ...followOf(c, watchedPaths(c.plan.config), (path) =>
              ignoredChange(c.plan.config, path),
            ),
          }),
        ),
      );
    });
}
