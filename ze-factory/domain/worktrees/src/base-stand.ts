import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model/internal/errors.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';

export interface BaseStand {
  readonly mainSha: string;
  readonly dirty: readonly string[];
  readonly newerSelf: boolean;
}
export interface StandInput {
  readonly mainClone: string;
  readonly baseRef: string;
  readonly startSha: string;
  readonly selfPaths: readonly string[];
}
export function standOnBase(git: GitPort, input: StandInput): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base')(async (ctx) => {
    await ctx.use(git.fetch());
    const dirty = await ctx.use(git.status(input.mainClone));
    const pinned = input.startSha === '' ? input.baseRef : input.startSha;
    const mainSha = await ctx.use(
      dirty.length > 0 ? git.head(input.mainClone) : git.standOn(pinned),
    );
    const changed = await ctx.use(git.changedFiles(input.startSha, input.baseRef, input.selfPaths));
    return { mainSha, dirty, newerSelf: changed.length > 0 };
  });
}
