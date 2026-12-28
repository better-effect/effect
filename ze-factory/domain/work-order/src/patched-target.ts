import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import {
  GRAPH_FILE,
  builtThere,
  isManifest,
  poolInputsOf,
  readySteps,
  shaBaseOf,
} from '@better-effect/zf-worktrees';
import type { ScratchBase } from '@better-effect/zf-worktrees';
import { MEASURE_BASE } from './measure-kit.ts';
import { ALL_STEPS, BUILD_STEP } from './prepare-steps.ts';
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
  change: (used: ListedScratch) => Partial<ListedScratch>,
): Op<void, StateError> {
  return op<{ errors: StateError }>('relisted-scratch')(async (ctx) => {
    const listed = await ctx.use(
      listedScratches(context.files, scratchListDirOf(context, place.runDir)),
    );
    const used = listed.findLast((entry) => entry.path === place.path);
    if (used === undefined) return;
    await ctx.use(listScratch(context, place.runDir, { ...used, ...change(used) }));
  });
}

function filesOf(patch: string): readonly string[] {
  return [...patch.matchAll(/^diff --git a\/(.+) b\/(.+)$/gmu)].flatMap(
    ([, from = '', to = '']) => [from, to],
  );
}

export function stepsKeptAfter(patch: string, buildStands = false): readonly string[] {
  const files = filesOf(patch);
  if (files.length === 0 || files.some(isManifest)) return [];
  return ALL_STEPS.filter((key) => buildStands || key !== BUILD_STEP);
}

export type PatchedPlace = ScratchListing &
  Partial<Pick<ScratchContext, 'builtFiles' | 'orderSpeed'>>;

function buildStandsAfter(context: PatchedPlace, path: string, patch: string): Op<boolean> {
  const { files, builtFiles = [], orderSpeed } = context;
  return op('patched-build-stands')(async (ctx) => {
    if (orderSpeed?.keepUntouchedBuild !== true) return false;
    const graph = await ctx.use(
      recover(files.readText(`${path}/${GRAPH_FILE}`), { StateError: (): undefined => undefined }),
    );
    if (!readySteps(poolInputsOf(graph), filesOf(patch)).includes(BUILD_STEP)) return false;
    return ctx.use(builtThere(files, path, builtFiles));
  });
}

export function forgetPatchedBuild(
  context: PatchedPlace,
  runDir: string,
  path: string,
  patch?: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('forget-patched-build')(async (ctx) => {
    const kept =
      patch === undefined
        ? undefined
        : stepsKeptAfter(patch, await ctx.use(buildStandsAfter(context, path, patch)));
    await ctx.use(
      relisted(context, { runDir, path }, (used) => ({
        prepared: false,
        ...(kept === undefined
          ? {}
          : { steps: kept.filter((key) => (used.steps ?? ALL_STEPS).includes(key)) }),
      })),
    );
  });
}

export function giveUpScratch(
  context: ScratchListing,
  runDir: string,
  path: string,
): Op<void, StateError> {
  return relisted(context, { runDir, path }, () => ({ prepared: false, unusable: true }));
}
