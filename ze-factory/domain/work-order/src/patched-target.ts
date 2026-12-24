import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { ScratchBase } from '@better-effect/zf-worktrees';
import { MEASURE_BASE } from './measure-kit.ts';
import { listedScratches, listScratch } from './scratch-request.ts';
import type { ScratchContext } from './scratch-request.ts';

export function patchedBuildBase(
  context: Pick<ScratchContext, 'git' | 'mainClone'>,
  base: ScratchBase,
): Op<ScratchBase | undefined> {
  return op('patched-build-base')(async (ctx) => {
    if (base !== MEASURE_BASE) return base;
    const main = await ctx.use(attemptGit(context.git.revParse(base, context.mainClone)));
    return main.ok && main.value !== undefined ? shaBaseOf(main.value) : undefined;
  });
}

export function forgetPatchedBuild(
  context: Pick<ScratchContext, 'files'>,
  runDir: string,
  path: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('forget-patched-build')(async (ctx) => {
    const listed = await ctx.use(listedScratches(context.files, runDir));
    const used = listed.findLast((entry) => entry.path === path);
    if (used === undefined) return;
    await ctx.use(listScratch(context.files, runDir, { ...used, prepared: false }));
  });
}
