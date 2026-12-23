import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  ItemSnapshot,
  OrderInput,
  QueueState,
  WorkOrder,
  GitError,
  StateError,
  WorktreeRecord,
} from '@better-effect/zf-model';
import { collectInputs } from './inputs-collect.ts';
import { INPUTS_FOLDER, writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { MEASURE_STATES } from './measure-kit.ts';
import { REPORT_STATES, reportedInputs } from './order-reports.ts';
import type { ReportFacts } from './order-reports.ts';
import { measureInputs } from './plan-measures.ts';
import type { Measured } from './plan-measures.ts';
import type { ScratchTarget } from './scratch-request.ts';
import { orderOf } from './order-build.ts';
import type { PrepareContext } from './order-build.ts';
import {
  prepareWorktree,
  makeWorktree,
  ownerOf,
  readWorktreeFacts,
  RESUMED_FILE,
  RESUMED_WHAT,
  worktreePlan,
} from '@better-effect/zf-worktrees';
import { logLeftovers, madeTreeOf } from './tree-facts.ts';
import type { MadeTree } from './tree-facts.ts';
import { routeInputOf, routeOf } from './route.ts';
import type { NoModelRoute, RouteResult } from './route.ts';
import { markersOf, stageSinceOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import { unknownCheckWords } from './snapshot.ts';
import type { Claimed } from '@better-effect/zf-claims';
import { orderProblems } from './work-order-schema.ts';
import { snapshotOf } from './order-snapshot.ts';
import { writeOrder } from './order-write.ts';
import type { PullHead, WorktreeFacts } from '@better-effect/zf-worktrees';

export { orderOf } from './order-build.ts';
export { followUpOf, nextFollowUpIndex, writeFollowUp, writeOrder } from './order-write.ts';
export type { OrderParts, PrepareContext } from './order-build.ts';

export type Prepared =
  | {
      readonly kind: 'ordered';
      readonly order: WorkOrder;
      readonly targetBranch: string;
      readonly step: string;
      readonly note: string | undefined;
      readonly stageSince: string | null;
    }
  | {
      readonly kind: 'no-model';
      readonly result: NoModelRoute;
      readonly stageSince: string | null;
    }
  | {
      readonly kind: 'failed';
      readonly cause: string;
      readonly detail: string;
      readonly worktree: WorktreeRecord | undefined;
    }
  | { readonly kind: 'stopped'; readonly worktree: WorktreeRecord | undefined };
const WRITE_STATES: readonly string[] = Object.freeze(['red', 'green']);

function inForkOf(context: PrepareContext, snapshot: ItemSnapshot): boolean {
  return (
    snapshot.pull !== undefined &&
    snapshot.pull.headRepository.toLowerCase() !== context.repository.toLowerCase()
  );
}

function forkEnd(
  context: PrepareContext,
  claimed: Claimed,
  snapshot: ItemSnapshot,
): Prepared | undefined {
  const { pull } = snapshot;
  if (pull === undefined || !inForkOf(context, snapshot) || !WRITE_STATES.includes(claimed.state)) {
    return undefined;
  }
  context.log?.event({
    slot: claimed.slot,
    runId: claimed.runId,
    event: 'pull-head-in-fork',
    detail: { head: pull.headRepository, repository: context.repository },
  });
  return failed(
    'pull-head-in-fork',
    `the head of PR #${String(pull.number)} is in ${pull.headRepository}, not in ${context.repository}: a write order cannot push to it`,
    undefined,
  );
}

function branchOf(context: PrepareContext, claimed: Claimed, snapshot: ItemSnapshot): string {
  const own = inForkOf(context, snapshot) ? undefined : snapshot.pull?.branch;
  return own === undefined || own === '' ? `issue-${String(claimed.issue)}` : own;
}

function failed(cause: string, detail: string, worktree: WorktreeRecord | undefined): Prepared {
  return { kind: 'failed', cause, detail, worktree };
}

type Written<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly detail: string };

function unwritable<A>(source: Op<A, StateError>): Op<Written<A>> {
  return recover(
    map(source, (value): Written<A> => ({ ok: true, value })),
    { StateError: (error: StateError): Written<A> => ({ ok: false, detail: error.message }) },
  );
}

type Tree =
  | {
      readonly kind: 'ready';
      readonly worktree: MadeTree | undefined;
      readonly note: string | undefined;
      readonly resumed: string | undefined;
    }
  | { readonly kind: 'end'; readonly end: Prepared };

function pullHeadOf(snapshot: ItemSnapshot): PullHead | undefined {
  const { pull } = snapshot;
  return pull === undefined ? undefined : { number: pull.number, headSha: pull.headSha };
}

type FactsRead =
  | { readonly ok: true; readonly value: WorktreeFacts }
  | { readonly ok: false; readonly detail: string };

function factsOf(
  context: PrepareContext,
  claimed: Claimed,
  input: { readonly snapshot: ItemSnapshot; readonly branch: string },
): Op<FactsRead, StateError> {
  return op<{ errors: StateError }>('prepare-facts')(async (ctx) => {
    const facts = await ctx.use(
      recover(
        map(
          readWorktreeFacts(context.git, context.files, {
            mainClone: context.mainClone,
            root: `${context.mainClone}/${context.worktreesFolder}`,
            state: claimed.state,
            issue: claimed.issue,
            branch: input.branch,
            pull: pullHeadOf(input.snapshot),
            continues: claimed.continues,
            leftovers: {
              owner: ownerOf(claimed.runId),
              instance: context.instance,
              standing: context.standing,
              lock: context.lock,
            },
          }),
          (value): FactsRead => ({ ok: true, value }),
        ),
        {
          GitError: (error: GitError): FactsRead => ({
            ok: false,
            detail: error.stderr === '' ? error.message : error.stderr,
          }),
          StateError: (error: StateError): FactsRead => ({ ok: false, detail: error.message }),
        },
      ),
    );
    if (facts.ok) logLeftovers(context, claimed, facts.value);
    return facts;
  });
}

function treeOf(
  context: PrepareContext,
  claimed: Claimed,
  snapshot: ItemSnapshot,
  branch: string,
): Op<Tree, StateError> {
  const aborted = (): boolean => context.signal.aborted;
  return op<{ errors: StateError }>('prepare-tree')(async (ctx) => {
    const facts = await ctx.use(factsOf(context, claimed, { snapshot, branch }));
    if (!facts.ok) {
      return { kind: 'end', end: failed('worktree-add-failed', facts.detail, undefined) };
    }
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: worktreePlan(facts.value),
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
    if (aborted()) return { kind: 'end', end: { kind: 'stopped', worktree: worktree?.record } };
    if (worktree === undefined) return { kind: 'ready', worktree, note, resumed };
    const prepared = await ctx.use(
      prepareWorktree(context.exec, context.files, {
        git: context.git,
        worktree: worktree.record.path,
        mainClone: context.mainClone,
        nxCacheFolder: context.nxCacheFolder,
        runDir: claimed.runDir,
        signal: context.signal,
        times: context.prepare,
      }),
    );
    if (prepared.kind === 'stopped') {
      return { kind: 'end', end: { kind: 'stopped', worktree: worktree.record } };
    }
    if (prepared.kind === 'failed') {
      return { kind: 'end', end: failed(prepared.cause, prepared.log, worktree.record) };
    }
    return { kind: 'ready', worktree, note, resumed };
  });
}

interface Finish {
  readonly claimed: Claimed;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly route: Extract<RouteResult, { kind: 'entry' }>;
  readonly branch: string;
  readonly tree: Extract<Tree, { kind: 'ready' }>;
}

function unknownWordsText(words: readonly string[]): string {
  return `check words that no list knows, read as pending: ${words.join(', ')}`;
}

function noteOf(note: string | undefined, snapshot: ItemSnapshot): string | undefined {
  const unknown = unknownCheckWords(snapshot.pull);
  if (unknown.length === 0) return note;
  const words = unknownWordsText(unknown);
  return note === undefined ? words : `${note}; ${words}`;
}

function unwritableInput(error: StateError): {
  readonly kind: 'unwritable';
  readonly detail: string;
} {
  return { kind: 'unwritable', detail: error.message };
}

function measuredOf(
  context: PrepareContext,
  claimed: Claimed,
  branch: string,
  facts: ReportFacts,
): Op<Measured | { readonly kind: 'unwritable'; readonly detail: string }> {
  const target: ScratchTarget = {
    slot: claimed.slot,
    state: claimed.state,
    issue: claimed.issue,
    branch,
    runId: claimed.runId,
    runDir: claimed.runDir,
  };
  if (REPORT_STATES.includes(claimed.state)) {
    return recover(reportedInputs(context, target, facts), { StateError: unwritableInput });
  }
  if (!MEASURE_STATES.includes(claimed.state)) {
    return op('measure-none')(async () =>
      Promise.resolve<Measured>({ kind: 'measured', refs: [] }),
    );
  }
  return recover(measureInputs(context, target, facts.list), { StateError: unwritableInput });
}

type Inputs =
  | { readonly kind: 'ready'; readonly inputs: readonly OrderInput[] }
  | { readonly kind: 'end'; readonly end: Prepared };

function resumedFile(text: string): InputFile {
  return { name: RESUMED_FILE, path: `${INPUTS_FOLDER}/${RESUMED_FILE}`, what: RESUMED_WHAT, text };
}

function inputsOf(context: PrepareContext, input: Finish): Op<Inputs, StateError> {
  const { claimed, snapshot, queue, markers, tree } = input;
  const record = tree.worktree?.record;
  return op<{ errors: StateError }>('order-inputs')(async (ctx) => {
    const list = await ctx.use(
      collectInputs(context.tracker, context.git, {
        state: claimed.state,
        snapshot,
        queue,
        markers,
        markerTexts: context.markerTexts,
        rows: context.rows,
        mainClone: context.mainClone,
        branch: input.branch,
        questionQueue: context.questionQueue,
      }),
    );
    const listed = tree.resumed === undefined ? list : [resumedFile(tree.resumed), ...list];
    const written = await ctx.use(unwritable(writeInputs(context.files, claimed.runDir, listed)));
    if (!written.ok) {
      return { kind: 'end', end: failed('run-folder-unwritable', written.detail, record) };
    }
    const measured = await ctx.use(
      measuredOf(context, claimed, input.branch, { tree: record?.path, list, markers }),
    );
    if (measured.kind === 'stopped')
      return { kind: 'end', end: { kind: 'stopped', worktree: record } };
    if (measured.kind === 'unwritable') {
      return { kind: 'end', end: failed('run-folder-unwritable', measured.detail, record) };
    }
    return { kind: 'ready', inputs: [...written.value, ...measured.refs] };
  });
}

function finishOrder(context: PrepareContext, input: Finish): Op<Prepared, StateError> {
  const aborted = (): boolean => context.signal.aborted;
  const { claimed, snapshot, queue, markers, route, tree } = input;
  const { worktree } = tree;
  return op<{ errors: StateError }>('finish-order')(async (ctx) => {
    const ready = await ctx.use(inputsOf(context, input));
    if (ready.kind === 'end') return ready.end;
    const order = orderOf({
      context,
      claimed,
      snapshot,
      queue,
      markers,
      entry: route.entry,
      worktree,
      inputs: ready.inputs,
    });
    const problems = orderProblems(order);
    if (problems.length > 0) return failed('order-invalid', problems.join('; '), worktree?.record);
    if (aborted()) return { kind: 'stopped', worktree: worktree?.record };
    const stored = await ctx.use(unwritable(writeOrder(context.files, order)));
    if (!stored.ok) return failed('run-folder-unwritable', stored.detail, worktree?.record);
    return {
      kind: 'ordered',
      order,
      targetBranch: input.branch,
      step: route.step,
      note: noteOf(tree.note, snapshot),
      stageSince: stageSinceOf(markers) ?? null,
    };
  });
}

export function prepareOrder(context: PrepareContext, claimed: Claimed): Op<Prepared, StateError> {
  const aborted = (): boolean => context.signal.aborted;
  return op<{ errors: StateError }>('prepare-order')(async (ctx) => {
    const read = await ctx.use(snapshotOf(context, claimed));
    if (read.kind === 'unreadable') return failed('snapshot-unreadable', read.detail, undefined);
    const { snapshot, queue } = read;
    const markers = markersOf(context.markerTexts, snapshot);
    const route = routeOf(routeInputOf(context, { snapshot, queue, markers }));
    if (route.kind === 'no-model') {
      const unknown = unknownCheckWords(snapshot.pull);
      const summary =
        unknown.length === 0
          ? route.result.summary
          : `${route.result.summary}; ${unknownWordsText(unknown)}`;
      return {
        kind: 'no-model',
        result: { ...route.result, summary },
        stageSince: stageSinceOf(markers) ?? null,
      };
    }
    if (aborted()) return { kind: 'stopped', worktree: undefined };
    const forked = forkEnd(context, claimed, snapshot);
    if (forked !== undefined) return forked;
    const branch = branchOf(context, claimed, snapshot);
    const tree = await ctx.use(treeOf(context, claimed, snapshot, branch));
    if (tree.kind === 'end') return tree.end;
    return ctx.use(
      finishOrder(context, { claimed, snapshot, queue, markers, route, branch, tree }),
    );
  });
}
