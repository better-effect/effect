import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { parseStartLine, startComment } from '@better-effect/zf-process-rules';
import type { SlotLine, StartLineFields } from '@better-effect/zf-process-rules';
import { isoStamp, NAME_WINDOW_MS } from './sweep-log.ts';
import type { SweepDeps } from './sweep-log.ts';

export const SWEEP_LOG_FOLLOWED = 'sweep-log-followed';
export const SWEEP_LOG_FOLLOW_FAILED = 'sweep-log-follow-failed';

export type FollowResult =
  | { readonly kind: 'same' }
  | {
      readonly kind: 'moved';
      readonly from: number;
      readonly to: number;
      readonly startCommentId: number;
    }
  | { readonly kind: 'no-open-log' }
  | { readonly kind: 'failed'; readonly why: string };

export interface FollowInput {
  readonly fields: StartLineFields | undefined;
  readonly lines: readonly SlotLine[];
  readonly now: number;
}

function failed(deps: SweepDeps, why: string, open: number): FollowResult {
  deps.log.event({ event: SWEEP_LOG_FOLLOW_FAILED, detail: { open, why } });
  return { kind: 'failed', why };
}

function movedTo(
  deps: SweepDeps,
  input: {
    readonly open: number;
    readonly input: FollowInput & { readonly fields: StartLineFields };
  },
): Op<FollowResult, StateError> {
  return op<{ errors: StateError }>('sweep-follow-move')(async (ctx) => {
    const { open, input: follow } = input;
    const from = deps.book.get().sweepLog.issue;
    const startID = follow.fields.startId;
    const body = startComment({ ...follow.fields, beat: isoStamp(follow.now) }, follow.lines);
    const posted = await ctx.use(tried(deps.tracker.postComment(open, body)));
    let id = posted.ok ? posted.value.id : undefined;
    if (!posted.ok && posted.error.class === 'ambiguous-write') {
      const since = isoStamp(follow.now - NAME_WINDOW_MS);
      const read = await ctx.use(tried(deps.tracker.comments(open, since)));
      id = read.ok
        ? read.value.find((comment) => parseStartLine(comment.body)?.startId === startID)?.id
        : undefined;
    }
    if (id === undefined) {
      return failed(deps, posted.ok ? 'no comment id' : posted.error.message, open);
    }
    const commentID = id;
    await ctx.use(
      deps.book.update((current) => ({
        ...current,
        sweepLog: { issue: open, startCommentId: commentID, endCommentId: null },
      })),
    );
    deps.log.event({ event: SWEEP_LOG_FOLLOWED, detail: { from, to: open } });
    return { kind: 'moved', from, to: open, startCommentId: commentID };
  });
}

export function followSweepLog(deps: SweepDeps, input: FollowInput): Op<FollowResult, StateError> {
  return op<{ errors: StateError }>('follow-sweep-log')(async (ctx) => {
    const { sweepLog } = deps.book.get();
    const { fields } = input;
    if (fields === undefined || sweepLog.endCommentId !== null || sweepLog.issue === 0) {
      return { kind: 'same' };
    }
    const found = await ctx.use(tried(mayOf(deps.tracker).sweepLog()));
    if (!found.ok) return failed(deps, found.error.message, sweepLog.issue);
    if (found.value === undefined) return { kind: 'no-open-log' };
    if (found.value.number === sweepLog.issue) return { kind: 'same' };
    return ctx.use(movedTo(deps, { open: found.value.number, input: { ...input, fields } }));
  });
}
