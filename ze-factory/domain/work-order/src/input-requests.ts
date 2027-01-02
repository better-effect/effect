import { createHash } from 'node:crypto';
import { all, map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import {
  ANSWER_CONCURRENCY,
  isSerialRequest,
  mergedInOrder,
  plannedOf,
  treeGroupsOf,
} from './answer-plan.ts';
import { remoteGathered, remoteGroupsOf } from './remote-answer.ts';
import type { RemoteGroup } from './remote-answer.ts';
import { requestStepsOf } from './prepare-steps.ts';
import type { Planned } from './answer-plan.ts';
import { asked, gatherIssue, gatherPull } from './gather-reads.ts';
import { collectInputs } from './inputs-collect.ts';
import { questionCacheOf } from './next-question.ts';
import { decideCommentFiles, writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { logTail } from './input-cut.ts';
import type { TreeStamp } from './tree-stamp.ts';
import { MAX_INPUT_ROUNDS, NO_LIMIT, readOf, serialLock } from '@better-effect/zf-model';
import {
  askedOf,
  input,
  json,
  requestFilesOf,
  SCRATCH_NOTE,
  SEARCH_LIMIT,
} from './request-kinds.ts';
import type {
  Answered,
  Gathered,
  InputRequest,
  RequestContext,
  RequestRun,
  Scratched,
} from './request-kinds.ts';
import { markerLookup, markersOf } from '@better-effect/zf-process-rules';
import { gatherRun, isRunRequest } from './run-requests.ts';
import type { RunRequest } from './run-requests.ts';
import { openRound, plainRound } from './requests-done.ts';
import type { OpenRound } from './requests-done.ts';
import { scratchGathered, scratchOf, scratchTargetOf } from './scratch-request.ts';
import type { ScratchRequest } from './scratch-request.ts';
import { readSnapshot } from './snapshot.ts';
import type { SnapshotUnreadable } from './snapshot.ts';
import { treeStampOf } from './tree-stamp.ts';
import { writeFollowUp } from './work-order.ts';
import type { FollowUpCause } from './follow-up-text.ts';

export { askedOf, MAX_INPUT_ROUNDS, requestFilesOf, SCRATCH_NOTE, SEARCH_LIMIT };
export type { Answered, InputRequest, RequestContext, RequestRun };

function gatherOther(
  context: RequestContext,
  request: OtherRequest,
  names: readonly string[],
): Op<Gathered> {
  const [first = ''] = names;
  return op('gather-other')(async (ctx) => {
    if (request.kind === 'search') {
      const found = await ctx.use(readOf(context.tracker.search(request.query)));
      return found.ok
        ? {
            files: [
              input(
                first,
                `Issues found for "${request.query}".`,
                json(found.value.slice(0, SEARCH_LIMIT)),
              ),
            ],
            failed: [],
          }
        : asked(request, names, found);
    }
    const text = await ctx.use(readOf(context.tracker.failedLog(request.run)));
    return text.ok
      ? {
          files: [
            input(first, `The failed steps of CI run ${String(request.run)}.`, logTail(text.value)),
          ],
          failed: [],
        }
      : asked(request, names, text);
  });
}

const DECIDE_BEFORE_PICK =
  'refused: the comments of the decision come after your pick; post your pick first, as "How you answer" says';

function gatherOwn(context: RequestContext, run: RequestRun, round: number): Op<Gathered> {
  const { order, claimed } = run;
  const name = `issue-${String(order.issue.number)}-r${String(round)}.md`;
  const failedTo = (text: string): Gathered => ({
    files: [input(name, 'The error of a request that failed.', `request failed: ${text}\n`)],
    failed: [{ asked: `issue ${String(order.issue.number)}`, file: name }],
  });
  const raw: Op<Gathered, SnapshotUnreadable | StateError> = op<{
    errors: SnapshotUnreadable | StateError;
  }>('gather-own')(async (ctx): Promise<Gathered> => {
    if (order.state === 'decide' && !run.pickPosted) return failedTo(DECIDE_BEFORE_PICK);
    const view = await ctx.use(
      readSnapshot(context.tracker, {
        issue: order.issue.number,
        pull: order.pull?.number,
        state: order.state,
        claimRefs: claimed.snapshot.claimRefs,
        now: context.now(),
      }),
    );
    const markers = markersOf(context.markerTexts, view.snapshot);
    const files =
      order.state === 'decide'
        ? decideCommentFiles(view.snapshot, markers)
        : await ctx.use(
            collectInputs(context.tracker, context.git, {
              state: order.state,
              snapshot: view.snapshot,
              queue: view.queue,
              markers,
              markerTexts: context.markerTexts,
              rows: context.rows,
              codes: markerLookup(context.markerRows ?? new Map()),
              mainClone: context.mainClone,
              branch: order.pull?.branch ?? `issue-${String(order.issue.number)}`,
              questionQueue: context.questionQueue,
              ...questionCacheOf(context),
            }),
          );
    return { files, failed: [] };
  });
  return recover(raw, {
    SnapshotUnreadable: (error: SnapshotUnreadable): Gathered =>
      failedTo(`${error.failure}: ${error.message}`),
    StateError: (error: StateError): Gathered => failedTo(`state: ${error.message}`),
  });
}

type OtherRequest = Extract<InputRequest, { kind: 'search' | 'failed-log' }>;

function gatherFor(
  context: RequestContext,
  run: RequestRun,
  request: Exclude<InputRequest, ScratchRequest | RunRequest>,
  names: readonly string[],
  round: number,
): Op<Gathered> {
  switch (request.kind) {
    case 'issue':
      return request.number === run.order.issue.number
        ? gatherOwn(context, run, round)
        : gatherIssue(context, request, names);
    case 'pr':
      return gatherPull(context, request, names);
    case 'search':
    case 'failed-log':
      return gatherOther(context, request, names);
    default:
      return request satisfies never;
  }
}

interface Stopped {
  readonly kind: 'stopped';
}

interface Step {
  readonly kind: 'gathered';
  readonly gathered: Gathered;
  readonly scratch: Scratched | undefined;
  readonly stamp?: TreeStamp | undefined;
}

function answerOne(
  context: RequestContext,
  run: RequestRun,
  item: Planned,
  open: OpenRound,
): Op<Step | Stopped, StateError> {
  const { request, slot } = item;
  return op<{ errors: StateError }>('answer-one')(async (ctx) => {
    if (request.kind === 'scratch-worktree') {
      const scratch = await ctx.use(
        scratchOf(
          context,
          scratchTargetOf(run.order),
          request.base,
          true,
          requestStepsOf(context.orderSpeed, request),
        ),
      );
      if (scratch.stopped) return { kind: 'stopped' };
      return { kind: 'gathered', gathered: scratchGathered(request, scratch), scratch };
    }
    if (isRunRequest(request)) {
      const stamp = await ctx.use(treeStampOf(context, run.order, request));
      const kept = open.found(item, stamp);
      if (kept !== undefined)
        return { kind: 'gathered', gathered: kept, scratch: undefined, stamp };
      const ran = await ctx.use(gatherRun(context, run, request, slot));
      if (ran.stopped) return { kind: 'stopped' };
      await ctx.use(open.keep(item, stamp, ran));
      return { kind: 'gathered', gathered: ran, scratch: undefined, stamp };
    }
    const names = requestFilesOf(request, slot.round, slot.ordinal);
    const gathered = await ctx.use(gatherFor(context, run, request, names, slot.round));
    return { kind: 'gathered', gathered, scratch: undefined };
  });
}

interface All {
  readonly kind: 'all';
  readonly list: readonly InputFile[];
  readonly failed: readonly { readonly asked: string; readonly file: string }[];
  readonly askedList: readonly string[];
  readonly proof: readonly string[];
  readonly scratch: Scratched | undefined;
}

function inOrder(
  context: RequestContext,
  run: RequestRun,
  items: readonly Planned[],
  open: OpenRound,
): Op<readonly (Step | Stopped)[], StateError> {
  return op<{ errors: StateError }>('answer-serial')(async (ctx) => {
    const steps: (Step | Stopped)[] = [];
    for (const item of items) {
      const step = await ctx.use(answerOne(context, run, item, open));
      steps.push(step);
      if (step.kind === 'stopped') break;
    }
    return steps;
  });
}

const STOPPED: Stopped = Object.freeze({ kind: 'stopped' });

function byTree(
  context: RequestContext,
  run: RequestRun,
  items: readonly Planned[],
  open: OpenRound,
): Op<readonly (Step | Stopped)[], StateError> {
  const { orderSpeed } = context;
  if (orderSpeed?.parallelRuns !== true) return inOrder(context, run, items, open);
  const making = { ...context, making: serialLock() };
  return op<{ errors: StateError }>('answer-by-tree')(async (ctx) => {
    const groups = treeGroupsOf(run.order, items);
    const done = await ctx.use(all(groups.map((group) => inOrder(making, run, group, open))));
    const steps = new Map<Planned, Step | Stopped>();
    for (const [at, group] of groups.entries()) {
      for (const [place, item] of group.entries()) steps.set(item, done[at]?.[place] ?? STOPPED);
    }
    return items.map((item) => steps.get(item) ?? STOPPED);
  });
}

type Stamps = ReadonlyMap<Planned, TreeStamp | undefined>;

function stampsOf(context: RequestContext, run: RequestRun, items: readonly Planned[]): Op<Stamps> {
  return op('answer-stamps')(async (ctx) => {
    const stamps = new Map<Planned, TreeStamp | undefined>();
    for (const item of items) {
      if (!isRunRequest(item.request)) continue;
      stamps.set(item, await ctx.use(treeStampOf(context, run.order, item.request)));
    }
    return stamps;
  });
}

function sentAway(
  context: RequestContext,
  run: RequestRun,
  group: RemoteGroup,
  kept: { readonly open: OpenRound; readonly stamps: Stamps },
): Op<readonly (readonly [Planned, Step])[]> {
  return op('answer-sent-away')(async (ctx) => {
    const steps: (readonly [Planned, Step])[] = [];
    for (const [item, gathered] of await ctx.use(remoteGathered(context, run.order, group))) {
      const stamp = kept.stamps.get(item);
      await ctx.use(kept.open.keep(item, stamp, gathered));
      steps.push([item, { kind: 'gathered', gathered, scratch: undefined, stamp }]);
    }
    return steps;
  });
}

function answerSerial(
  context: RequestContext,
  run: RequestRun,
  items: readonly Planned[],
  open: OpenRound,
): Op<readonly (Step | Stopped)[], StateError> {
  if (context.requestExecutor === undefined) return byTree(context, run, items, open);
  return op<{ errors: StateError }>('answer-serial-beside')(async (ctx) => {
    const stamps = await ctx.use(stampsOf(context, run, items));
    const fresh = items.filter((item) => open.found(item, stamps.get(item)) === undefined);
    const groups = await ctx.use(remoteGroupsOf(context, run.order, fresh));
    const away = new Set(groups.flatMap(({ parts }) => parts.map(({ item }) => item)));
    const near = items.filter((item) => !away.has(item));
    const done = await ctx.use(
      all({
        near: byTree(context, run, near, open),
        away: all(groups.map((group) => sentAway(context, run, group, { open, stamps }))),
      }),
    );
    const steps = new Map<Planned, Step | Stopped>(done.away.flat());
    for (const [at, item] of near.entries()) steps.set(item, done.near[at] ?? STOPPED);
    const fallen = context.signal.aborted ? [] : items.filter((item) => !steps.has(item));
    const late = await ctx.use(byTree(context, run, fallen, open));
    for (const [at, item] of fallen.entries()) steps.set(item, late[at] ?? STOPPED);
    return items.map((item) => steps.get(item) ?? STOPPED);
  });
}

function answersIn(request: InputRequest, step: Step): readonly unknown[] {
  if (request.kind === 'scratch-worktree') return [];
  return step.stamp === undefined ? step.gathered.files.map((file) => file.text) : [step.stamp];
}

function proofOf(
  planned: readonly Planned[],
  steps: readonly (Step | Stopped)[],
): readonly string[] {
  return planned.map(({ request }, index) => {
    const step = steps[index];
    const answers = step?.kind === 'gathered' ? answersIn(request, step) : [];
    return createHash('sha256')
      .update(JSON.stringify([request, answers]))
      .digest('hex');
  });
}

function repeatsOnly(
  context: RequestContext,
  run: RequestRun,
  proof: readonly string[],
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('input-progress')(async (ctx) => {
    const { marks = [], repeated = false } = run;
    const again = proof.every((each) => marks.includes(each));
    if (again && repeated) return true;
    const progressMarks = [...new Set([...marks, ...proof])];
    await ctx.use(context.record({ progressMarks, inputRepeated: again }));
    return false;
  });
}

function answerAll(
  context: RequestContext,
  run: RequestRun,
  given: { readonly requests: readonly InputRequest[]; readonly open: OpenRound },
): Op<All | Stopped, StateError> {
  return op<{ errors: StateError }>('answer-all')(async (ctx) => {
    const planned = plannedOf(given.requests, given.open.round);
    const reading = planned.filter((item) => !isSerialRequest(item.request));
    const serial = planned.filter((item) => isSerialRequest(item.request));
    const done = await ctx.use(
      all({
        reads: all(
          reading.map((item) => answerOne(context, run, item, given.open)),
          { concurrency: ANSWER_CONCURRENCY },
        ),
        serial: answerSerial(context, run, serial, given.open),
      }),
    );
    const steps = mergedInOrder(planned, done);
    const list: InputFile[] = [];
    const failed: { asked: string; file: string }[] = [];
    let scratch: Scratched | undefined;
    for (const step of steps) {
      if (step.kind === 'stopped') return { kind: 'stopped' };
      list.push(...step.gathered.files);
      failed.push(...step.gathered.failed);
      scratch = step.scratch ?? scratch;
    }
    return {
      kind: 'all',
      list,
      failed,
      askedList: planned.map((item) => item.asked),
      proof: proofOf(planned, steps),
      scratch,
    };
  });
}

function inputLimitOf(context: RequestContext): number {
  return context.limits?.inputRounds ?? MAX_INPUT_ROUNDS;
}

export function answerRequests(
  context: RequestContext,
  run: RequestRun,
  requests: readonly InputRequest[],
): Op<Answered, StateError> {
  return op<{ errors: StateError }>('answer-requests')(async (ctx) => {
    const open = requests.some(isRunRequest)
      ? await ctx.use(
          openRound(context.files, {
            runDir: run.order.runDir,
            privateDir: context.privateDir,
            rounds: run.rounds,
          }),
        )
      : plainRound(run.rounds);
    const { round } = open;
    const limit = inputLimitOf(context);
    if (round > limit) {
      return {
        kind: 'failed',
        cause: 'too-many-input-rounds',
        detail: `round ${String(round)} of inputs asked in ${run.order.runId}, the limit is ${String(limit)}`,
      };
    }
    await ctx.use(context.record({ rounds: round }));
    const answered = await ctx.use(answerAll(context, run, { requests, open }));
    if (answered.kind === 'stopped') return { kind: 'stopped' };
    const { list, failed, askedList, scratch } = answered;
    if (limit === NO_LIMIT && (await ctx.use(repeatsOnly(context, run, answered.proof)))) {
      return {
        kind: 'failed',
        cause: 'input-repeated',
        detail: `round ${String(round)} of inputs in ${run.order.runId} asked again only for inputs that had not changed`,
      };
    }
    const written = await ctx.use(
      recover(
        map(writeInputs(context.files, run.order.runDir, list), (refs) => ({
          ok: true as const,
          refs,
        })),
        { StateError: (error: StateError) => ({ ok: false as const, detail: error.message }) },
      ),
    );
    if (!written.ok)
      return { kind: 'failed', cause: 'run-folder-unwritable', detail: written.detail };
    const cause: FollowUpCause = {
      kind: 'inputs',
      asked: askedList,
      files: written.refs.filter((ref) => !failed.some((item) => ref.name === item.file)),
      failed: failed.map((item) => ({
        asked: item.asked,
        file: `${run.order.runDir}/inputs/${item.file}`,
      })),
      scratch: scratch?.info,
      pickPosted: run.pickPosted,
    };
    const follow = await ctx.use(
      recover(
        map(writeFollowUp(context.files, run.order, cause), (value) => ({
          ok: true as const,
          value,
        })),
        { StateError: (error: StateError) => ({ ok: false as const, detail: error.message }) },
      ),
    );
    if (follow.ok) await ctx.use(open.close());
    return follow.ok
      ? { kind: 'follow-up', k: follow.value.k, path: follow.value.path, cause }
      : { kind: 'failed', cause: 'run-folder-unwritable', detail: follow.detail };
  });
}
