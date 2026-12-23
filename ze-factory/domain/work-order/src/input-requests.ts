import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, Read } from '@better-effect/zf-model';
import { collectInputs } from './inputs-collect.ts';
import { questionCacheOf } from './next-question.ts';
import { decideCommentFiles, issueText, writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { cutJSONList, LIST_NOTE, logTail, shortened } from './input-cut.ts';
import { MAX_INPUT_ROUNDS, readOf } from '@better-effect/zf-model';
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
import { markersOf } from '@better-effect/zf-process-rules';
import { gatherRun, isRunRequest } from './run-requests.ts';
import type { RunRequest } from './run-requests.ts';
import { scratchGathered, scratchOf, scratchTargetOf } from './scratch-request.ts';
import type { ScratchRequest } from './scratch-request.ts';
import { checkStateOf, readSnapshot } from './snapshot.ts';
import type { SnapshotUnreadable } from './snapshot.ts';
import { writeFollowUp } from './work-order.ts';
import type { FollowUpCause } from './follow-up-text.ts';

export { askedOf, MAX_INPUT_ROUNDS, requestFilesOf, SCRATCH_NOTE, SEARCH_LIMIT };
export type { Answered, InputRequest, RequestContext, RequestRun };

function failedFile(
  name: string,
  error: { readonly class: string; readonly message: string },
): InputFile {
  return input(
    name,
    'The error of a request that failed.',
    `request failed: ${error.class}: ${error.message}\n`,
  );
}

function asked(
  request: InputRequest,
  names: readonly string[],
  result: Read<readonly InputFile[]>,
): Gathered {
  if (result.ok) return { files: result.value, failed: [] };
  const [first = ''] = names;
  return {
    files: [failedFile(first, result.error)],
    failed: [{ asked: askedOf(request), file: first }],
  };
}

function gatherIssue(
  context: RequestContext,
  request: IssueRequest,
  names: readonly string[],
): Op<Gathered> {
  const [first = '', second = ''] = names;
  const label = `#${String(request.number)}`;
  return op('gather-issue')(async (ctx) => {
    const issue = await ctx.use(readOf(context.tracker.issue(request.number)));
    if (!issue.ok) return asked(request, [first], issue);
    const comments = await ctx.use(readOf(context.tracker.comments(request.number)));
    const head = input(
      first,
      `The title, state, labels and body of ${label}.`,
      issueText(issue.value),
    );
    if (!comments.ok) {
      const gathered = asked(request, [second], comments);
      return { files: [head, ...gathered.files], failed: gathered.failed };
    }
    return {
      files: [
        head,
        input(
          second,
          `Every comment of ${label}. ${LIST_NOTE}`,
          json(cutJSONList('comments', comments.value, shortened).value),
        ),
      ],
      failed: [],
    };
  });
}

function gatherPull(
  context: RequestContext,
  request: PullRequestRef,
  names: readonly string[],
): Op<Gathered> {
  const [first = '', second = '', third = '', fourth = '', fifth = ''] = names;
  const label = `the PR #${String(request.number)}`;
  return op('gather-pr')(async (ctx) => {
    const pull = await ctx.use(readOf(context.tracker.pull(request.number)));
    if (!pull.ok) return asked(request, names, pull);
    const comments = await ctx.use(readOf(context.tracker.pullComments(request.number)));
    if (!comments.ok) return asked(request, names, comments);
    const { reviews, reviewComments, checks, ...view } = pull.value;
    return {
      files: [
        input(first, `${label}: number, title, body, state and head.`, json(view)),
        input(
          second,
          `Every comment of ${label}. ${LIST_NOTE}`,
          json(cutJSONList('comments', comments.value, shortened).value),
        ),
        input(third, `Every review of ${label}.`, json(reviews)),
        input(fourth, `Every inline review comment of ${label}.`, json(reviewComments)),
        input(
          fifth,
          `Each check of the head of ${label}.`,
          json(checks.map((c) => ({ name: c.name, state: checkStateOf(c), link: c.link }))),
        ),
      ],
      failed: [],
    };
  });
}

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

type IssueRequest = Extract<InputRequest, { number: number }>;
type PullRequestRef = IssueRequest;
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

interface Step {
  readonly kind: 'gathered';
  readonly gathered: Gathered;
  readonly scratch: Scratched | undefined;
}

function answerOne(
  context: RequestContext,
  run: RequestRun,
  request: InputRequest,
  slot: { readonly round: number; readonly ordinal: number },
): Op<Step | { readonly kind: 'stopped' }, StateError> {
  return op<{ errors: StateError }>('answer-one')(async (ctx) => {
    if (request.kind === 'scratch-worktree') {
      const scratch = await ctx.use(scratchOf(context, scratchTargetOf(run.order), request.base));
      if (scratch.stopped) return { kind: 'stopped' };
      return { kind: 'gathered', gathered: scratchGathered(request, scratch), scratch };
    }
    if (isRunRequest(request)) {
      const ran = await ctx.use(gatherRun(context, run, request, slot));
      return ran.stopped
        ? { kind: 'stopped' }
        : { kind: 'gathered', gathered: ran, scratch: undefined };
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
  readonly scratch: Scratched | undefined;
}

function answerAll(
  context: RequestContext,
  run: RequestRun,
  given: { readonly requests: readonly InputRequest[]; readonly round: number },
): Op<All | { readonly kind: 'stopped' }, StateError> {
  return op<{ errors: StateError }>('answer-all')(async (ctx) => {
    const list: InputFile[] = [];
    const failed: { asked: string; file: string }[] = [];
    const askedList: string[] = [];
    let searches = 0;
    let runs = 0;
    let scratch: Scratched | undefined;
    for (const request of given.requests) {
      askedList.push(askedOf(request));
      if (request.kind === 'search') searches += 1;
      if (isRunRequest(request)) runs += 1;
      const step = await ctx.use(
        answerOne(context, run, request, {
          round: given.round,
          ordinal: request.kind === 'search' ? searches : runs,
        }),
      );
      if (step.kind === 'stopped') return { kind: 'stopped' };
      list.push(...step.gathered.files);
      failed.push(...step.gathered.failed);
      scratch = step.scratch ?? scratch;
    }
    return { kind: 'all', list, failed, askedList, scratch };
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
    const round = run.rounds + 1;
    const limit = inputLimitOf(context);
    if (round > limit) {
      return {
        kind: 'failed',
        cause: 'too-many-input-rounds',
        detail: `round ${String(round)} of inputs asked in ${run.order.runId}, the limit is ${String(limit)}`,
      };
    }
    await ctx.use(context.record({ rounds: round }));
    const all = await ctx.use(answerAll(context, run, { requests, round }));
    if (all.kind === 'stopped') return { kind: 'stopped' };
    const { list, failed, askedList, scratch } = all;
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
    return follow.ok
      ? { kind: 'follow-up', k: follow.value.k, path: follow.value.path, cause }
      : { kind: 'failed', cause: 'run-folder-unwritable', detail: follow.detail };
  });
}
