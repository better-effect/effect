import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, GitError, TrackerError, withBudget } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteFailure, WriteJob } from './effect-types.ts';
import { STAGE } from './effect-kinds.ts';
import { readBack } from './effect-back.ts';
import { ownershipGate, unknownCauseOf } from './effect-own.ts';
import { ownerNow } from './effect-recheck.ts';
import { writeEffect } from './effect-write.ts';
import { CONTENT_REFUSED_WORD, defectOf, GIT_CLASS } from './git-words.ts';

import type { StateError, FailureClass, WorkState } from '@better-effect/zf-model';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'defect'; readonly cause: string }
  | { readonly kind: 'unowned'; readonly cause: string }
  | { readonly kind: 'content-refused'; readonly why: string }
  | {
      readonly kind: 'used-up';
      readonly cls: FailureClass;
      readonly attempts: number;
      readonly detail?: string;
    };

export function retryLine(
  cls: FailureClass,
  action: string,
  attemptNumber: number,
  budget: number,
): string {
  return `retry in handle-a-refused-write: ${cls} ${action} attempt ${String(attemptNumber)} of ${String(budget)}`;
}

export function classOf(error: WriteFailure): FailureClass {
  if (error instanceof TrackerError) return error.class;
  return GIT_CLASS[error.message] ?? 'outage';
}

function defectOfFailure(error: WriteFailure): string | undefined {
  return error instanceof TrackerError ? undefined : defectOf(error.message);
}

function trackerOf(error: WriteFailure): TrackerError {
  return error instanceof TrackerError
    ? error
    : new TrackerError({ message: error.message, class: 'outage', status: undefined, write: true });
}

type SwapState = Written | 'add-target' | undefined;

function swapMoved(job: WriteJob, count: number): Op<SwapState> {
  return op('retry-swap-labels')(async (ctx) => {
    const { d, effect, i } = job;
    if (effect.kind !== 'swap-state-label') return undefined;
    const read = await ctx.use(
      attempt(
        withBudget(() => d.tracker.issue(i.order.issue.number), {
          budgets: d.budgets,
          wait: d.wait,
        }),
      ),
    );
    if (read.kind === 'failed') {
      return { kind: 'used-up', cls: read.error.class, attempts: count };
    }
    const { labels } = read.value;
    if (labels.includes(`${STAGE}${effect.from}`)) return undefined;
    if (labels.includes(`${STAGE}${effect.to}`)) return { kind: 'ok', receipt: {} };
    if (!labels.some((label) => label.startsWith(STAGE))) return 'add-target';
    return {
      kind: 'used-up',
      cls: 'invalid-transition',
      attempts: count,
      detail: `the label ${STAGE}${effect.from} is gone since the first try, so the swap is not sent again`,
    };
  });
}

function targetLabel(job: WriteJob): Op<Receipt, WriteFailure> {
  return op<{ errors: WriteFailure }>('write-target-label')(async (ctx) => {
    const { effect, d, i } = job;
    if (effect.kind !== 'swap-state-label') return {};
    await ctx.use(d.tracker.addLabel(i.order.issue.number, `${STAGE}${effect.to}`));
    return {};
  });
}

type NextWrite =
  | { readonly end: Written }
  | { readonly end?: undefined; readonly write: (job: WriteJob) => Op<Receipt, WriteFailure> };

function nextWrite(job: WriteJob, first: boolean, sent: number): Op<NextWrite> {
  return op('retry-next-write')(async (ctx) => {
    const state = first ? undefined : await ctx.use(swapMoved(job, sent));
    if (state === undefined) return { write: writeEffect };
    return state === 'add-target' ? { write: targetLabel } : { end: state };
  });
}

const DETAIL_LIMIT = 300;

export function detailOf(error: WriteFailure): string {
  return (error.message.trim().split('\n')[0] ?? '').slice(0, DETAIL_LIMIT);
}

const CONTENT_LINE: Readonly<RegExp> = Object.freeze(/^.*\bGH(?:013|001)\b.*$/mu);
const CONTENT_LINE_LIMIT = 200;

function contentWhy(error: WriteFailure): string | undefined {
  if (!(error instanceof GitError) || error.message !== CONTENT_REFUSED_WORD) return undefined;
  const line = CONTENT_LINE.exec(error.stderr)?.[0] ?? '';
  return line
    .replace(/^remote:\s*/u, '')
    .trim()
    .slice(0, CONTENT_LINE_LIMIT);
}

function earlyEnd(error: WriteFailure): Written | undefined {
  const why = contentWhy(error);
  if (why !== undefined) return { kind: 'content-refused', why };
  const defect = defectOfFailure(error);
  return defect === undefined ? undefined : { kind: 'defect', cause: defect };
}

function stopOf(job: WriteJob, first: boolean): Op<Written | undefined> {
  return op('write-owner-stop')(async (ctx) => {
    const gate = await ctx.use(ownerNow(job, first));
    if (gate.kind === 'lost') return { kind: 'lost', holderState: gate.holderState };
    return gate.kind === 'unknown-used-up'
      ? { kind: 'unowned', cause: unknownCauseOf(gate, gate.cls) }
      : undefined;
  });
}

function ambiguousEnd(job: WriteJob, count: number): Op<Written | undefined> {
  return op('write-ambiguous-end')(async (ctx) => {
    const back = await ctx.use(attempt(readBack(job)));
    if (back.kind === 'ok' && back.value !== undefined) return { kind: 'ok', receipt: back.value };
    const gate = await ctx.use(ownershipGate(job.d, job.i.run));
    if (gate.kind === 'lost') return { kind: 'lost', holderState: gate.holderState };
    return gate.kind === 'unknown-used-up'
      ? { kind: 'used-up', cls: gate.cls, attempts: count }
      : undefined;
  });
}

export function writeRetrying(job: WriteJob, action: string): Op<Written, StateError> {
  const issue = job.i.order.issue.number;
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    for (let first = true; ; first = false) {
      const stopped = await ctx.use(stopOf(job, first));
      if (stopped !== undefined) return stopped;
      const count = await ctx.use(job.d.attempts.count(issue, action));
      const next = await ctx.use(nextWrite(job, first, count - 1));
      if (next.end !== undefined) return next.end;
      const tried = await ctx.use(attempt(next.write(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      const early = earlyEnd(tried.error);
      if (early !== undefined) return early;
      const cls = classOf(tried.error);
      const settled =
        cls === 'ambiguous-write' ? await ctx.use(ambiguousEnd(job, count)) : undefined;
      if (settled !== undefined) return settled;
      if (count >= job.d.budgets[cls]) {
        return { kind: 'used-up', cls, attempts: count, detail: detailOf(tried.error) };
      }
      await ctx.sleep(job.d.wait(trackerOf(tried.error), count));
    }
  });
}
