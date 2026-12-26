import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { RequestContext, RequestRun } from './request-kinds.ts';
import {
  headOfScratch,
  listedScratches,
  listScratch,
  scratchListDirOf,
  scratchOf,
  scratchTargetOf,
} from './scratch-request.ts';

export type PlanTree =
  | { readonly kind: 'tree'; readonly path: string }
  | { readonly kind: 'failed'; readonly why: string }
  | { readonly kind: 'stopped' };

function standsAt(context: RequestContext, path: string, sha: string): Op<boolean> {
  return op('plan-tree-stands')(async (ctx) => {
    const head = await ctx.use(headOfScratch(context, path));
    if (head.sha !== sha) return false;
    const status = await ctx.use(attemptGit(context.git.status(path)));
    return status.ok && status.value.length === 0;
  });
}

function ownTree(
  context: RequestContext,
  runDir: string,
  sha: string,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('plan-tree-own')(async (ctx) => {
    const listed = await ctx.use(listedScratches(context.files, scratchListDirOf(context, runDir)));
    const last = new Map(listed.map((entry) => [entry.path, entry]));
    for (const { path, unusable } of last.values()) {
      if (unusable !== true && (await ctx.use(standsAt(context, path, sha)))) return path;
    }
    return undefined;
  });
}

export function planTreeOf(
  context: RequestContext,
  { order }: Pick<RequestRun, 'order'>,
  sha: string,
): Op<PlanTree, StateError> {
  return op<{ errors: StateError }>('plan-tree')(async (ctx) => {
    const own = await ctx.use(ownTree(context, order.runDir, sha));
    if (own !== undefined) return { kind: 'tree', path: own };
    const made = await ctx.use(
      scratchOf(context, scratchTargetOf(order), shaBaseOf(sha), false, []),
    );
    if (made.stopped) return { kind: 'stopped' };
    if (made.info === undefined) {
      return { kind: 'failed', why: made.failed[0] ?? 'no scratch worktree' };
    }
    await ctx.use(listScratch(context, order.runDir, { ...made.info, prepared: false }));
    return { kind: 'tree', path: made.info.path };
  });
}
