import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, insideBy } from '@better-effect/zf-model';
import type {
  ItemSnapshot,
  OrderInput,
  OrderPointer,
  QueueState,
  StateError,
  WorkOrder,
} from '@better-effect/zf-model';
import { collectInputs } from './inputs-collect.ts';
import { questionCacheOf, questionWaitOf } from './next-question.ts';
import { DIFF_FILE, INPUTS_FOLDER, writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { MEASURE_STATES } from './measure-kit.ts';
import { REPORT_STATES, reportedInputs } from './order-reports.ts';
import type { ReportFacts } from './order-reports.ts';
import { planProofInputs } from './plan-proof.ts';
import { measureInputs } from './plan-measures.ts';
import type { Measured } from './plan-measures.ts';
import type { ScratchTarget } from './scratch-request.ts';
import { orderOf } from './order-build.ts';
import type { PrepareContext } from './order-build.ts';
import { mainConflictInputs } from './main-conflict.ts';
import { RESUMED_FILE, RESUMED_WHAT } from '@better-effect/zf-worktrees';
import { WIP_FILE, WIP_WHAT, wipInputText } from './wip-input.ts';
import { failed } from './prepared.ts';
import type { Prepared } from './prepared.ts';
import { isSwapRepair } from './swap-repair.ts';
import { treeOf } from './tree-prepare.ts';
import type { Collect, Tree } from './tree-prepare.ts';
import { routeInputOf, routeOf } from './route.ts';
import type { RouteResult } from './route.ts';
import { markersOf, stageSinceOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import { unknownCheckWords } from './snapshot.ts';
import type { Claimed } from '@better-effect/zf-claims';
import { orderProblems } from './work-order-schema.ts';
import { prepareFaultFile } from './prepare-fault.ts';
import { snapshotOf, unreadCauseOf } from './order-snapshot.ts';
import { unreadThreadsOf } from './unread-threads.ts';
import { codePointers } from './code-pointers.ts';
import { orderStepsOf } from './order-pack.ts';
import type { OrderSteps } from './order-pack.ts';
import { writeOrder } from './order-write.ts';

export { orderOf } from './order-build.ts';
export { followUpOf, nextFollowUpIndex, writeFollowUp, writeOrder } from './order-write.ts';
export type { OrderParts, PrepareContext } from './order-build.ts';
export type { Prepared } from './prepared.ts';

const WRITE_STATES: readonly string[] = Object.freeze(['red', 'green']);

function inForkOf(context: Pick<PrepareContext, 'repository'>, snapshot: ItemSnapshot): boolean {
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

export function branchOf(
  context: Pick<PrepareContext, 'repository'>,
  claimed: Pick<Claimed, 'issue'>,
  snapshot: ItemSnapshot,
): string {
  const own = inForkOf(context, snapshot) ? undefined : snapshot.pull?.branch;
  return own === undefined || own === '' ? `issue-${String(claimed.issue)}` : own;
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

interface Finish {
  readonly claimed: Claimed;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly route: Extract<RouteResult, { kind: 'entry' }>;
  readonly branch: string;
  readonly tree: Extract<Tree, { kind: 'ready' }>;
  readonly steps: OrderSteps;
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
  | {
      readonly kind: 'ready';
      readonly inputs: readonly OrderInput[];
      readonly pointers: readonly OrderPointer[];
    }
  | { readonly kind: 'end'; readonly end: Prepared };

function namedFile(name: string, what: string, text: string): InputFile {
  return { name, path: `${INPUTS_FOLDER}/${name}`, what, text };
}

function earlierWork(
  context: PrepareContext,
  issue: number,
  resumed: string | undefined,
): Op<readonly InputFile[]> {
  return op('order-earlier-work')(async (ctx) => {
    const wip = context.wip === true ? await ctx.use(wipInputText(context, issue)) : undefined;
    return [
      ...(resumed === undefined ? [] : [namedFile(RESUMED_FILE, RESUMED_WHAT, resumed)]),
      ...(wip === undefined ? [] : [namedFile(WIP_FILE, WIP_WHAT, wip)]),
    ];
  });
}

interface Collecting {
  readonly claimed: Claimed;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly branch: string;
  readonly steps: OrderSteps;
}

function collectOf(context: PrepareContext, input: Collecting): Collect {
  return collectInputs(context.tracker, context.git, {
    state: input.claimed.state,
    snapshot: input.snapshot,
    queue: input.queue,
    markers: input.markers,
    markerTexts: context.markerTexts,
    rows: context.rows,
    codes: input.steps.codes,
    mainClone: context.mainClone,
    branch: input.branch,
    questionQueue: context.questionQueue,
    ...questionCacheOf(context),
    ...questionWaitOf(context),
    kit: context.kit,
  });
}

function pointersOf(
  context: PrepareContext,
  input: Finish,
  list: readonly InputFile[],
): Op<readonly OrderPointer[]> {
  return codePointers(context.git, {
    state: input.claimed.state,
    tree: input.tree.worktree?.record.path ?? context.mainClone,
    patch: list.find((file) => file.name === DIFF_FILE)?.text ?? '',
    body: input.snapshot.issue.body,
  });
}

function writtenInputs(
  context: PrepareContext,
  { claimed, tree }: Finish,
  listed: readonly InputFile[],
): Op<readonly OrderInput[], StateError> {
  return op<{ errors: StateError }>('written-inputs')(async (ctx) => {
    const names = tree.worktree?.mainConflicts ?? [];
    const conflicts = await ctx.use(mainConflictInputs(context, claimed.runDir, names));
    return ctx.use(writeInputs(context.files, claimed.runDir, [...conflicts, ...listed]));
  });
}

function inputsOf(context: PrepareContext, input: Finish): Op<Inputs, StateError> {
  const { claimed, tree } = input;
  const record = tree.worktree?.record;
  const { markers } = input;
  return op<{ errors: StateError }>('order-inputs')(async (ctx) => {
    const list = tree.collected ?? (await ctx.use(collectOf(context, input)));
    const unread =
      context.mergeNeedsThreads === true ? unreadThreadsOf(claimed.state, list) : undefined;
    if (unread !== undefined) {
      return { kind: 'end', end: failed(unread.cause, unread.detail, record) };
    }
    const earlier = await ctx.use(earlierWork(context, claimed.issue, tree.resumed));
    const proof = await ctx.use(
      planProofInputs({ ...context, ...claimed }, claimed.state, markers),
    );
    const known = [...earlier, ...list, ...proof];
    const listed = tree.fault === undefined ? known : [prepareFaultFile(tree.fault), ...known];
    const written = await ctx.use(unwritable(writtenInputs(context, input, listed)));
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
    const pointers = await ctx.use(pointersOf(context, input, list));
    return { kind: 'ready', inputs: [...written.value, ...measured.refs], pointers };
  });
}

function storedOrder(
  context: PrepareContext,
  input: Finish,
  order: WorkOrder,
): Op<void, StateError> {
  return writeOrder(context.files, order, input.steps.pack, input.tree.worktree?.steps);
}

function finishOrder(context: PrepareContext, input: Finish): Op<Prepared, StateError> {
  const aborted = (): boolean => context.signal.aborted;
  const { claimed, snapshot, queue, markers, route, tree } = input;
  const { worktree } = tree;
  return op<{ errors: StateError }>('finish-order')(async (ctx) => {
    const ready = await ctx.use(insideBy(context.meter, 'order:inputs', inputsOf(context, input)));
    if (ready.kind === 'end') return ready.end;
    const main = await ctx.use(attemptGit(context.git.revParse('origin/main', context.mainClone)));
    const order = orderOf({
      originMain: main.ok ? main.value : undefined,
      pack: input.steps.pack,
      codes: input.steps.codes,
      context,
      claimed,
      snapshot,
      queue,
      markers,
      entry: route.entry,
      worktree,
      inputs: ready.inputs,
      pointers: ready.pointers,
    });
    const problems = orderProblems(order);
    if (problems.length > 0) return failed('order-invalid', problems.join('; '), worktree?.record);
    if (aborted()) return { kind: 'stopped', worktree: worktree?.record };
    const written = await ctx.use(
      insideBy(context.meter, 'order:write', unwritable(storedOrder(context, input, order))),
    );
    if (!written.ok) return failed('run-folder-unwritable', written.detail, worktree?.record);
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
  const { meter } = context;
  return op<{ errors: StateError }>('prepare-order')(async (ctx) => {
    const read = await ctx.use(insideBy(meter, 'order:snapshot', snapshotOf(context, claimed)));
    if (read.kind === 'unreadable')
      return failed(unreadCauseOf(read.failure), read.detail, undefined);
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
    const steps = await ctx.use(
      insideBy(
        meter,
        'order:steps',
        orderStepsOf(context, claimed, { entry: route.entry, markers }),
      ),
    );
    const collect = collectOf(context, { claimed, snapshot, queue, markers, branch, steps });
    const holdHead = isSwapRepair(claimed.state, snapshot, markers);
    const tree = await ctx.use(
      insideBy(
        meter,
        'order:tree',
        treeOf(context, claimed, { snapshot, branch, holdHead, collect }),
      ),
    );
    if (tree.kind === 'end') return tree.end;
    return ctx.use(
      finishOrder(context, { claimed, snapshot, queue, markers, route, branch, tree, steps }),
    );
  });
}
