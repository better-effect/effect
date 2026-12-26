import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ItemSnapshot, StateError } from '@better-effect/zf-model';
import { makeWorktree, prepareWorktree, worktreePlan } from '@better-effect/zf-worktrees';
import type { PoolNote, WorktreeFacts } from '@better-effect/zf-worktrees';
import type { Claimed } from '@better-effect/zf-claims';
import type { InputFile } from './inputs.ts';
import type { PrepareContext } from './order-build.ts';
import { branchChangesOf } from './prepare-fault.ts';
import { orderStepsOf } from './prepare-steps.ts';
import { failed } from './prepared.ts';
import type { Prepared } from './prepared.ts';
import { readyStepsOf } from './room-steps.ts';
import { factsOf, madeTreeOf } from './tree-facts.ts';
import type { MadeTree } from './tree-facts.ts';

export type Tree =
  | {
      readonly kind: 'ready';
      readonly worktree: MadeTree | undefined;
      readonly note: string | undefined;
      readonly resumed: string | undefined;
      readonly fault?: string | undefined;
      readonly collected?: readonly InputFile[];
    }
  | { readonly kind: 'end'; readonly end: Prepared };

export type Collect = Op<readonly InputFile[], StateError>;

interface MadeInput {
  readonly worktree: MadeTree | undefined;
  readonly note: string | undefined;
  readonly resumed: string | undefined;
  readonly skip: boolean;
  readonly room?: PoolNote | undefined;
}

function preparedTree(
  context: PrepareContext,
  claimed: Claimed,
  input: MadeInput,
): Op<Tree, StateError> {
  const { worktree, note, resumed } = input;
  return op<{ errors: StateError }>('prepared-tree')(async (ctx) => {
    if (context.signal.aborted) {
      return { kind: 'end', end: { kind: 'stopped', worktree: worktree?.record } };
    }
    if (worktree === undefined || input.skip) return { kind: 'ready', worktree, note, resumed };
    const steps = orderStepsOf(context.orderSpeed, claimed.state);
    const ready = await ctx.use(
      readyStepsOf(context, { room: input.room, head: worktree.baseSha }),
    );
    const changed = await ctx.use(branchChangesOf(context.git, worktree.record.path));
    const prepared = await ctx.use(
      prepareWorktree(context.exec, context.files, {
        git: context.git,
        worktree: worktree.record.path,
        mainClone: context.mainClone,
        nxCacheFolder: context.nxCacheFolder,
        runDir: claimed.runDir,
        privateDir: context.privateDir,
        head: worktree.baseSha,
        signal: context.signal,
        times: context.prepare,
        changed,
        skip: ready,
        steps,
      }),
    );
    if (prepared.kind === 'stopped') {
      return { kind: 'end', end: { kind: 'stopped', worktree: worktree.record } };
    }
    if (prepared.kind === 'failed') {
      return { kind: 'end', end: failed(prepared.cause, prepared.log, worktree.record) };
    }
    const tree =
      steps === undefined ? worktree : { ...worktree, steps: [...new Set([...steps, ...ready])] };
    return { kind: 'ready', worktree: tree, note, resumed, fault: prepared.branchFault };
  });
}

function adoptedTree(
  context: PrepareContext,
  claimed: Claimed,
  at: { readonly branch: string; readonly holdHead: boolean },
): Op<Tree | undefined, StateError> {
  return op<{ errors: StateError }>('adopted-tree')(async (ctx) => {
    if (claimed.continues !== undefined || context.adopt === undefined) return undefined;
    const taken = await ctx.use(
      context.adopt({
        state: claimed.state,
        issue: claimed.issue,
        ...at,
        runId: claimed.runId,
        signal: context.signal,
        record: (worktree) => context.record({ worktree }),
      }),
    );
    if (taken.kind === 'none') return undefined;
    if (taken.kind === 'failed') {
      return { kind: 'end', end: failed('worktree-add-failed', taken.detail, taken.record) };
    }
    const worktree = madeTreeOf(context, claimed, taken.made);
    return ctx.use(
      preparedTree(context, claimed, {
        worktree,
        note: taken.made.note,
        resumed: undefined,
        skip: taken.fresh,
        room: taken.made.room,
      }),
    );
  });
}

function madeAndPrepared(
  context: PrepareContext,
  claimed: Claimed,
  facts: WorktreeFacts,
  holdHead: boolean,
): Op<Tree, StateError> {
  return op<{ errors: StateError }>('made-and-prepared')(async (ctx) => {
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: worktreePlan(facts),
        runId: claimed.runId,
        instance: context.instance,
        scratch: false,
        holdHead,
        takeRoom: context.takeRoom,
        record: (worktree) => context.record({ worktree }),
      }),
    );
    if (made.kind === 'failed') {
      return { kind: 'end', end: failed(made.cause, made.detail, made.record) };
    }
    const worktree = made.kind === 'made' ? madeTreeOf(context, claimed, made) : undefined;
    const { note, resumed } = made.kind === 'made' ? made : { note: undefined, resumed: undefined };
    const room = made.kind === 'made' ? made.room : undefined;
    return ctx.use(preparedTree(context, claimed, { worktree, note, resumed, skip: false, room }));
  });
}

function withCollected(tree: Tree, collected: readonly InputFile[]): Tree {
  return tree.kind === 'ready' ? { ...tree, collected } : tree;
}

export function treeOf(
  context: PrepareContext,
  claimed: Claimed,
  input: {
    readonly snapshot: ItemSnapshot;
    readonly branch: string;
    readonly holdHead: boolean;
    readonly collect: Collect;
  },
): Op<Tree, StateError> {
  const { snapshot, branch, holdHead, collect } = input;
  return op<{ errors: StateError }>('prepare-tree')(async (ctx) => {
    const adopted = await ctx.use(adoptedTree(context, claimed, { branch, holdHead }));
    if (adopted !== undefined) return adopted;
    const facts = await ctx.use(factsOf(context, claimed, { snapshot, branch, holdHead }));
    if (!facts.ok) {
      return { kind: 'end', end: failed('worktree-add-failed', facts.detail, undefined) };
    }
    const both = await ctx.use(
      all({ tree: madeAndPrepared(context, claimed, facts.value, holdHead), list: collect }),
    );
    return withCollected(both.tree, both.list);
  });
}
