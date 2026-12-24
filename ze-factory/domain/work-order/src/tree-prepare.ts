import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { ItemSnapshot, StateError } from '@better-effect/zf-model';
import { makeWorktree, prepareWorktree, worktreePlan } from '@better-effect/zf-worktrees';
import type { WorktreeFacts } from '@better-effect/zf-worktrees';
import { ADOPTED_FILE, ADOPT_FILE_MAX, adoptedOf, adoptedText } from '@better-effect/zf-claims';
import type { AdoptedRecord, Claimed } from '@better-effect/zf-claims';
import type { InputFile } from './inputs.ts';
import type { PrepareContext } from './order-build.ts';
import { branchChangesOf } from './prepare-fault.ts';
import { failed } from './prepared.ts';
import type { Prepared } from './prepared.ts';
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
    const changed = await ctx.use(branchChangesOf(context.git, worktree.record.path));
    const prepared = await ctx.use(
      prepareWorktree(context.exec, context.files, {
        git: context.git,
        worktree: worktree.record.path,
        mainClone: context.mainClone,
        nxCacheFolder: context.nxCacheFolder,
        runDir: claimed.runDir,
        signal: context.signal,
        times: context.prepare,
        changed,
      }),
    );
    if (prepared.kind === 'stopped') {
      return { kind: 'end', end: { kind: 'stopped', worktree: worktree.record } };
    }
    if (prepared.kind === 'failed') {
      return { kind: 'end', end: failed(prepared.cause, prepared.log, worktree.record) };
    }
    return { kind: 'ready', worktree, note, resumed, fault: prepared.branchFault };
  });
}

function adoptedTree(
  context: PrepareContext,
  claimed: Claimed,
  branch: string,
): Op<Tree | undefined, StateError> {
  return op<{ errors: StateError }>('adopted-tree')(async (ctx) => {
    if (claimed.continues !== undefined || context.adopt === undefined) return undefined;
    const taken = await ctx.use(
      context.adopt({
        state: claimed.state,
        issue: claimed.issue,
        branch,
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
      }),
    );
  });
}

function madeAndPrepared(
  context: PrepareContext,
  claimed: Claimed,
  facts: WorktreeFacts,
): Op<Tree, StateError> {
  return op<{ errors: StateError }>('made-and-prepared')(async (ctx) => {
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: worktreePlan(facts),
        runId: claimed.runId,
        instance: context.instance,
        scratch: false,
        record: (worktree) => context.record({ worktree }),
      }),
    );
    if (made.kind === 'failed') {
      return { kind: 'end', end: failed(made.cause, made.detail, made.record) };
    }
    const worktree = made.kind === 'made' ? madeTreeOf(context, claimed, made) : undefined;
    const { note, resumed } = made.kind === 'made' ? made : { note: undefined, resumed: undefined };
    return ctx.use(preparedTree(context, claimed, { worktree, note, resumed, skip: false }));
  });
}

function withCollected(tree: Tree, collected: readonly InputFile[]): Tree {
  return tree.kind === 'ready' ? { ...tree, collected } : tree;
}

function headProblem(
  context: PrepareContext,
  worktree: MadeTree | undefined,
  record: AdoptedRecord,
): Op<string | undefined> {
  return op('adopted-head')(async (ctx) => {
    if (worktree === undefined) return record.head === null ? undefined : 'worktree-missing';
    if (record.head === null) return 'worktree-new';
    const { path } = worktree.record;
    const head = await ctx.use(attempt(context.git.head(path)));
    if (head.kind !== 'ok') return 'head-unreadable';
    if (head.value !== record.head) return 'head-moved';
    const status = await ctx.use(attempt(context.git.status(path)));
    if (status.kind !== 'ok') return 'head-unreadable';
    return status.value.length === 0 ? undefined : 'worktree-not-clean';
  });
}

function adoptionChecked(
  context: PrepareContext,
  claimed: Claimed,
  tree: Tree,
): Op<Tree, StateError> {
  return op<{ errors: StateError }>('adoption-checked')(async (ctx) => {
    if (tree.kind !== 'ready') return tree;
    const file = `${claimed.runDir}/${ADOPTED_FILE}`;
    const read = await ctx.use(context.files.readSafe(file, ADOPT_FILE_MAX));
    const record = read.kind === 'text' ? adoptedOf(read.text) : undefined;
    if (record === undefined || record.status === 'refused') return tree;
    const reason = await ctx.use(headProblem(context, tree.worktree, record));
    const next: AdoptedRecord =
      reason === undefined
        ? { ...record, status: 'confirmed' }
        : { ...record, status: 'refused', reason };
    await ctx.use(context.files.writeText(file, adoptedText(next)));
    if (reason !== undefined) {
      context.log?.event({
        slot: claimed.slot,
        runId: claimed.runId,
        event: 'result-not-adopted',
        detail: { issue: claimed.issue, from: record.from, reason },
      });
    }
    return tree;
  });
}

export function treeOf(
  context: PrepareContext,
  claimed: Claimed,
  input: {
    readonly snapshot: ItemSnapshot;
    readonly branch: string;
    readonly collect: Collect;
  },
): Op<Tree, StateError> {
  const { snapshot, branch, collect } = input;
  return op<{ errors: StateError }>('prepare-tree')(async (ctx) => {
    const adopted = await ctx.use(adoptedTree(context, claimed, branch));
    if (adopted !== undefined) return ctx.use(adoptionChecked(context, claimed, adopted));
    const facts = await ctx.use(factsOf(context, claimed, { snapshot, branch }));
    if (!facts.ok) {
      return { kind: 'end', end: failed('worktree-add-failed', facts.detail, undefined) };
    }
    const both = await ctx.use(
      all({ tree: madeAndPrepared(context, claimed, facts.value), list: collect }),
    );
    const tree = await ctx.use(adoptionChecked(context, claimed, both.tree));
    return withCollected(tree, both.list);
  });
}
