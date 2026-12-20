import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model/internal/documents.ts';
import { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import {
  endLine,
  parseEndLine,
  parseStartLine,
} from '@better-effect/zf-process-rules/internal/markers.ts';
import type { DirectorState, EndReason } from '@better-effect/zf-model/internal/model.ts';
import type { SlotReport } from '@better-effect/zf-sessions/internal/session-types.ts';
import { isoStamp, NAME_WINDOW_MS, openStarts, startLineOf } from './sweep-log.ts';
import type { SweepDeps } from './sweep-log.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export const END_NOT_POSTED = 'end-line-not-posted';

export interface EndLineInput {
  readonly reason: EndReason;
  readonly outcomes: ReadonlyMap<string, number>;
  readonly liveClaims: readonly number[] | 'unknown';
}
export type EndLineResult =
  | { readonly kind: 'posted'; readonly id: number }
  | { readonly kind: 'refused'; readonly line: string };

function ownStart(
  comments: readonly TrackerComment[],
  state: DirectorState,
): TrackerComment | undefined {
  return comments.find(
    (comment) =>
      comment.author === state.login && parseStartLine(comment.body)?.startId === state.startId,
  );
}

function ownEnd(
  comments: readonly TrackerComment[],
  login: string,
  startID: string,
): TrackerComment | undefined {
  return comments.find(
    (comment) => comment.author === login && parseEndLine(comment.body)?.startId === startID,
  );
}

function failure(message: string): TrackerError {
  return new TrackerError({ message, class: 'unrecognized', status: undefined, write: false });
}

function crashLines(
  state: DirectorState,
  previous: DirectorState | undefined,
  comments: readonly TrackerComment[],
  now: number,
): readonly string[] {
  const self = { login: state.login, machine: state.machine };
  const lines: string[] = [];
  const base = {
    at: isoStamp(now),
    login: state.login,
    machine: state.machine,
    reason: 'crash',
  } as const;
  const old = previous;
  if (
    old !== undefined &&
    old.sweepLog.startCommentId !== null &&
    old.sweepLog.endCommentId === null &&
    old.startId !== state.startId &&
    ownEnd(comments, state.login, old.startId) === undefined
  ) {
    lines.push(
      endLine({
        ...base,
        startId: old.startId,
        runs: old.counters.runs,
        outcomes: new Map<string, number>(),
        liveClaims: old.slots.flatMap((slot) => (slot.run === null ? [] : [slot.run.issue])),
      }),
    );
  }
  for (const open of openStarts(comments, self, state.startId, now)) {
    if (open.startId === old?.startId) continue;
    lines.push(
      endLine({
        ...base,
        startId: open.startId,
        runs: 0,
        outcomes: new Map<string, number>(),
        liveClaims: 'unknown',
      }),
    );
  }
  return lines;
}

function postCrashLines(deps: SweepDeps, log: number, lines: readonly string[]): Op<void> {
  return op('post-crash-lines')(async (ctx) => {
    for (const line of lines) {
      const posted = await ctx.use(tried(deps.tracker.postComment(log, line)));
      if (!posted.ok) {
        deps.log.event({
          event: END_NOT_POSTED,
          detail: { line, why: posted.error.message },
        });
      }
    }
  });
}

function logOf(deps: SweepDeps): Op<number, TrackerError> {
  return op<{ errors: TrackerError }>('sweep-log-issue')(async (ctx) => {
    const known = deps.book.get().sweepLog.issue;
    if (known > 0) return known;
    const found = await ctx.use(deps.tracker.sweepLog());
    return found === undefined ? ctx.fail(failure('no open sweep log')) : found.number;
  });
}

export function postStartLine(
  deps: SweepDeps,
  input: {
    readonly reports: readonly SlotReport[];
    readonly previous: DirectorState | undefined;
    readonly liftHold: boolean;
  },
): Op<number, TrackerError | StateError> {
  return op<{ errors: TrackerError | StateError }>('post-start-line')(async (ctx) => {
    const state = deps.book.get();
    const log = await ctx.use(logOf(deps));
    const now = deps.clock.now();
    const since = isoStamp(Date.parse(state.startedAt) - NAME_WINDOW_MS);
    const comments = await ctx.use(deps.tracker.comments(log, since));
    await ctx.use(postCrashLines(deps, log, crashLines(state, input.previous, comments, now)));
    const done = ownStart(comments, state);
    let id = done?.id;
    if (id === undefined) {
      await ctx.use(
        deps.book.update((current) => ({
          ...current,
          sweepLog: { issue: log, startCommentId: null, endCommentId: null },
        })),
      );
      const line = startLineOf(state, input.reports, now);
      const posted = await ctx.use(tried(deps.tracker.postComment(log, line)));
      if (posted.ok) id = posted.value.id;
      else if (posted.error.class === 'ambiguous-write') {
        const again = await ctx.use(deps.tracker.comments(log, since));
        id = ownStart(again, state)?.id;
        if (id === undefined) return ctx.fail(posted.error);
      } else return ctx.fail(posted.error);
    }
    const commentID = id;
    await ctx.use(
      deps.book.update((current) => ({
        ...current,
        hold: input.liftHold ? null : current.hold,
        sweepLog: { ...current.sweepLog, issue: log, startCommentId: commentID },
      })),
    );
    return commentID;
  });
}

function printed(deps: SweepDeps, line: string): EndLineResult {
  deps.log.say(line);
  return { kind: 'refused', line };
}

export function postEndLine(deps: SweepDeps, input: EndLineInput): Op<EndLineResult, StateError> {
  return op<{ errors: StateError }>('post-end-line')(async (ctx) => {
    const state = deps.book.get();
    const { sweepLog } = state;
    if (sweepLog.endCommentId !== null) return { kind: 'posted', id: sweepLog.endCommentId };
    const line = endLine({
      at: isoStamp(deps.clock.now()),
      startId: state.startId,
      login: state.login,
      machine: state.machine,
      reason: input.reason,
      runs: state.counters.runs,
      outcomes: input.outcomes,
      liveClaims: input.liveClaims,
    });
    if (sweepLog.startCommentId === null) return printed(deps, line);
    const record = async (id: number): Promise<EndLineResult> => {
      await ctx.use(
        deps.book.update((current) => ({
          ...current,
          sweepLog: { ...current.sweepLog, endCommentId: id },
        })),
      );
      return { kind: 'posted', id };
    };
    const since = isoStamp(Date.parse(state.startedAt));
    const read = await ctx.use(tried(deps.tracker.comments(sweepLog.issue, since)));
    if (!read.ok) {
      deps.log.event({ event: END_NOT_POSTED, detail: { line, why: read.error.message } });
      return printed(deps, line);
    }
    const existing = ownEnd(read.value, state.login, state.startId);
    if (existing !== undefined) return record(existing.id);
    const posted = await ctx.use(tried(deps.tracker.postComment(sweepLog.issue, line)));
    if (posted.ok) return record(posted.value.id);
    deps.log.event({ event: END_NOT_POSTED, detail: { line, why: posted.error.message } });
    return printed(deps, line);
  });
}
