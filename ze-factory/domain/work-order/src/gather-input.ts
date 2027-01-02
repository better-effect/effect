import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { asked, gatherIssue, gatherPull } from './gather-reads.ts';
import { collectInputs } from './inputs-collect.ts';
import { questionCacheOf } from './next-question.ts';
import { decideCommentFiles } from './inputs.ts';
import { logTail } from './input-cut.ts';
import { readOf } from '@better-effect/zf-model';
import { input, json, SEARCH_LIMIT } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, RequestRun } from './request-kinds.ts';
import { markerLookup, markersOf } from '@better-effect/zf-process-rules';
import type { RunRequest } from './run-requests.ts';
import type { ScratchRequest } from './scratch-request.ts';
import { readSnapshot } from './snapshot.ts';
import type { SnapshotUnreadable } from './snapshot.ts';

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

export function gatherFor(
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
