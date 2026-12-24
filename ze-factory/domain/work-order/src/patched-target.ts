import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { ScratchBase } from '@better-effect/zf-worktrees';
import { MEASURE_BASE } from './measure-kit.ts';
import { listedScratches, listScratch, scratchListDirOf } from './scratch-request.ts';
import type { ListedScratch, ScratchContext, ScratchListing } from './scratch-request.ts';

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

function relisted(
  context: ScratchListing,
  place: { readonly runDir: string; readonly path: string },
  change: Partial<ListedScratch>,
): Op<void, StateError> {
  return op<{ errors: StateError }>('relisted-scratch')(async (ctx) => {
    const listed = await ctx.use(
      listedScratches(context.files, scratchListDirOf(context, place.runDir)),
    );
    const used = listed.findLast((entry) => entry.path === place.path);
    if (used === undefined) return;
    await ctx.use(listScratch(context, place.runDir, { ...used, ...change }));
  });
}

export function forgetPatchedBuild(
  context: ScratchListing,
  runDir: string,
  path: string,
): Op<void, StateError> {
  return relisted(context, { runDir, path }, { prepared: false });
}

export function giveUpScratch(
  context: ScratchListing,
  runDir: string,
  path: string,
): Op<void, StateError> {
  return relisted(context, { runDir, path }, { prepared: false, unusable: true });
}
