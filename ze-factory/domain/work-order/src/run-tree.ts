import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { ScratchBase } from '@better-effect/zf-worktrees';
import type { RequestContext, RequestRun, Scratched } from './request-kinds.ts';
import { patchedBuildBase } from './patched-target.ts';
import { builtOrderTree } from './order-tree-build.ts';
import { installedScratchOf } from './room-scratch.ts';
import { scratchOf, scratchTargetOf } from './scratch-request.ts';
import type { ScratchTarget } from './scratch-request.ts';

export const PATCH_REFUSED = 'the patch does not apply';

export type RunTree =
  | {
      readonly kind: 'tree';
      readonly path: string;
      readonly label: string;
      readonly patched: boolean;
    }
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'stopped' };

interface Place {
  readonly at: string | undefined;
  readonly base?: ScratchBase | undefined;
  readonly patch: string | undefined;
  readonly builds?: boolean;
  readonly steps?: readonly string[] | undefined;
}

type Choice =
  | { readonly kind: 'order'; readonly path: string }
  | { readonly kind: 'scratch'; readonly base: ScratchBase; readonly named: string }
  | { readonly kind: 'refused'; readonly why: string };

export function resolvedAt(
  context: RequestContext,
  branch: string,
  at: string,
): Op<string | undefined> {
  return op('run-tree-at')(async (ctx) => {
    const full = await ctx.use(attemptGit(context.git.revParse(at, context.mainClone)));
    if (!full.ok || full.value === undefined) return undefined;
    const listed = await ctx.use(
      attemptGit(
        context.git.listCommits(context.mainClone, {
          include: `origin/${branch}`,
          exclude: ['origin/main'],
          noMerges: false,
        }),
      ),
    );
    return listed.ok && listed.value.includes(full.value) ? full.value : undefined;
  });
}

const SHORTEST_SHA = 7;

function atOrderHead(context: RequestContext, order: WorkOrder, place: Place): Op<boolean> {
  return op('run-tree-at-head')(async (ctx) => {
    const { at, patch } = place;
    if (order.worktree === null || patch !== undefined || at === undefined) return false;
    if (at.length < SHORTEST_SHA) return false;
    const head = await ctx.use(attemptGit(context.git.head(order.worktree.path)));
    return head.ok && head.value.startsWith(at);
  });
}

function patchedBuildChoice(context: RequestContext, named: ScratchBase): Op<Choice> {
  return op('run-tree-patched-build')(async (ctx) => {
    const base = await ctx.use(patchedBuildBase(context, named));
    return base === undefined
      ? { kind: 'refused', why: `${named} cannot be read` }
      : { kind: 'scratch', base, named };
  });
}

function atChoice(
  context: RequestContext,
  order: WorkOrder,
  input: { readonly branch: string; readonly at: string; readonly place: Place },
): Op<Choice> {
  const { branch, at, place } = input;
  return op('run-tree-choice-at')(async (ctx) => {
    if (await ctx.use(atOrderHead(context, order, place))) {
      return { kind: 'order', path: order.worktree?.path ?? '' };
    }
    const sha = await ctx.use(resolvedAt(context, branch, at));
    return sha === undefined
      ? { kind: 'refused', why: `${at} is no commit of the branch ${branch}` }
      : { kind: 'scratch', base: shaBaseOf(sha), named: sha };
  });
}

function choiceOf(
  context: RequestContext,
  order: WorkOrder,
  input: { readonly target: ScratchTarget; readonly place: Place },
): Op<Choice> {
  const { target, place } = input;
  const defaultBase: ScratchBase = order.pull === null ? 'origin/main' : 'issue-branch';
  return op('run-tree-choice')(async (ctx) => {
    if (place.at !== undefined) {
      return ctx.use(atChoice(context, order, { branch: target.branch, at: place.at, place }));
    }
    const named = place.base ?? defaultBase;
    if (place.builds === true && place.patch !== undefined) {
      return ctx.use(patchedBuildChoice(context, named));
    }
    if (place.base !== undefined) return { kind: 'scratch', base: place.base, named };
    if (place.patch === undefined && order.worktree !== null) {
      return { kind: 'order', path: order.worktree.path };
    }
    return { kind: 'scratch', base: defaultBase, named };
  });
}

function patchedTree(context: RequestContext, path: string, patch: string): Op<string | undefined> {
  return op('run-tree-patch')(async (ctx) => {
    const applied = await ctx.use(attemptGit(context.git.applyPatch(path, patch, false, 'nowarn')));
    return applied.ok ? undefined : applied.detail;
  });
}

function installedOf(
  context: RequestContext,
  target: ScratchTarget,
  base: ScratchBase,
  steps: readonly string[] | undefined,
): Op<Scratched, StateError> {
  return op<{ errors: StateError }>('run-tree-installed')(async (ctx) => {
    const made = await ctx.use(scratchOf(context, target, base, false, steps));
    if (made.info !== undefined) {
      return ctx.use(installedScratchOf(context, target, made.info, steps));
    }
    return { ...made, failed: made.failed.map((why) => `no scratch worktree: ${why}`) };
  });
}

function scratchTree(
  context: RequestContext,
  target: ScratchTarget,
  input: {
    readonly choice: Extract<Choice, { kind: 'scratch' }>;
    readonly patch: string | undefined;
    readonly steps: readonly string[] | undefined;
  },
): Op<RunTree, StateError> {
  const { choice, patch, steps } = input;
  return op<{ errors: StateError }>('run-tree-scratch')(async (ctx) => {
    const scratch = await ctx.use(installedOf(context, target, choice.base, steps));
    if (scratch.stopped) return { kind: 'stopped' };
    const path = scratch.info?.path;
    if (path === undefined) {
      return { kind: 'refused', why: scratch.failed[0] ?? 'no scratch worktree: unknown' };
    }
    const stopped = scratch.info?.conflicts ?? [];
    if (stopped.length > 0) {
      return {
        kind: 'refused',
        why: `the merge of main stopped with conflicts in: ${stopped.join(', ')}. Report the conflict; the specs do not run on a conflicted tree`,
      };
    }
    const label = `a scratch worktree \`${path}\` at \`${choice.named}\``;
    if (patch === undefined) return { kind: 'tree', path, label, patched: false };
    const failed = await ctx.use(patchedTree(context, path, patch));
    return failed === undefined
      ? { kind: 'tree', path, label, patched: true }
      : { kind: 'refused', why: `${PATCH_REFUSED}: ${failed}` };
  });
}

export function runTreeOf(
  context: RequestContext,
  run: RequestRun,
  place: Place,
): Op<RunTree, StateError> {
  const target = scratchTargetOf(run.order);
  return op<{ errors: StateError }>('run-tree')(async (ctx) => {
    const choice = await ctx.use(choiceOf(context, run.order, { target, place }));
    if (choice.kind === 'refused') return choice;
    if (choice.kind === 'order') {
      const built = await ctx.use(builtOrderTree(context, run.order));
      if (built.kind !== 'built') return built;
      return {
        kind: 'tree',
        path: choice.path,
        label: 'the worktree of your order',
        patched: false,
      };
    }
    return ctx.use(
      scratchTree(context, target, { choice, patch: place.patch, steps: place.steps }),
    );
  });
}
