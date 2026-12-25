import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WorkOrder } from '@better-effect/zf-model';
import { prepareWorktree } from '@better-effect/zf-worktrees';
import { branchChangesOf } from './prepare-fault.ts';
import { isBuilt, withBuilt } from './prepare-steps.ts';
import type { RequestContext } from './request-kinds.ts';
import { UNINSTALLED_FAULT } from './room-scratch.ts';

export type BuiltTree =
  | { readonly kind: 'built' }
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'stopped' };

export function builtOrderTree(
  context: RequestContext,
  order: Pick<WorkOrder, 'worktree' | 'runDir'>,
): Op<BuiltTree> {
  return op('order-tree-built')(async (ctx): Promise<BuiltTree> => {
    const { worktree, runDir } = order;
    const steps = worktree?.steps;
    if (worktree === null || steps === undefined || isBuilt(steps)) return { kind: 'built' };
    const done = await ctx.use(
      prepareWorktree(context.exec, context.files, {
        git: context.git,
        worktree: worktree.path,
        mainClone: context.mainClone,
        nxCacheFolder: context.nxCacheFolder,
        runDir,
        privateDir: context.privateDir,
        head: worktree.baseSha,
        signal: context.signal,
        times: context.prepare,
        changed: await ctx.use(branchChangesOf(context.git, worktree.path)),
        steps: withBuilt(steps),
        skip: steps,
      }),
    );
    if (done.kind === 'ready') return { kind: 'built' };
    if (done.kind === 'stopped') return { kind: 'stopped' };
    return { kind: 'refused', why: `${UNINSTALLED_FAULT}: ${done.cause}; see ${done.log}` };
  });
}
