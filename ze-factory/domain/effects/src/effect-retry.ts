import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  attempt,
  GitError,
  isUnsent,
  PUSH_CONTENT_REFUSED,
  TrackerError,
  withBudget,
} from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { EffectOf, WriteFailure, WriteJob } from './effect-types.ts';
import { detailOf } from './effect-detail.ts';
import { STAGE } from './effect-kinds.ts';
import { isFinalStale, lookBack } from './effect-look-back.ts';
import type { Unread } from './effect-look-back.ts';
import { ownershipGate, unknownCauseOf } from './effect-own.ts';
import { ownerNow } from './effect-recheck.ts';
import { isLeftStage, writeEffect } from './effect-write.ts';
import { defectOf, GIT_CLASS } from './git-words.ts';

import type { StateError, FailureClass, WorkState } from '@better-effect/zf-model';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'defect'; readonly cause: string }
  | { readonly kind: 'unowned'; readonly cause: string; readonly unwritten?: boolean }
  | { readonly kind: 'content-refused'; readonly why: string }
  | Unread
  | {
      readonly kind: 'used-up';
      readonly cls: FailureClass;
      readonly attempts: number;
      readonly unwritten?: boolean;
      readonly detail?: string;
      readonly retryAfterMs?: number | undefined;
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

const CONTENT_LINE: Readonly<RegExp> = Object.freeze(/^.*\bGH(?:013|001)\b.*$/mu);
const CONTENT_LINE_LIMIT = 200;

function contentWhy(error: WriteFailure): string | undefined {
  if (!(error instanceof GitError) || error.message !== PUSH_CONTENT_REFUSED) return undefined;
  const line = CONTENT_LINE.exec(error.stderr)?.[0] ?? '';
  return line
    .replace(/^remote:\s*/u, '')
    .trim()
    .slice(0, CONTENT_LINE_LIMIT);
}

function isSpent(job: WriteJob, error: WriteFailure, sent: number): boolean {
  const held = error instanceof TrackerError && error.refused !== undefined;
  return held || sent >= job.d.budgets[classOf(error)];
}

function wroteNothing(job: WriteJob, error: WriteFailure): boolean {
  return isUnsent(error) || (job.effect.kind === 'open-pr' && classOf(error) === 'rate-limited');
}

function sentCount(job: WriteJob, action: string, error: WriteFailure): Op<number, StateError> {
  const issue = job.i.order.issue.number;
  const { attempts } = job.d;
  return isUnsent(error) ? attempts.read(issue, action) : attempts.count(issue, action);
}

function earlyEnd(job: WriteJob, error: WriteFailure, sent: number): Written | undefined {
  if (isLeftStage(error)) return { kind: 'used-up', cls: 'stale', attempts: sent };
  if (isFinalStale(job.effect, classOf(error))) {
    return { kind: 'used-up', cls: 'stale', attempts: sent, detail: detailOf(error) };
  }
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
    const looked = await ctx.use(lookBack(job));
    if (looked.kind === 'unread') return looked;
    if (looked.receipt !== undefined) return { kind: 'ok', receipt: looked.receipt };
    const gate = await ctx.use(ownershipGate(job.d, job.i.run));
    if (gate.kind === 'lost') return { kind: 'lost', holderState: gate.holderState };
    return gate.kind === 'unknown-used-up'
      ? { kind: 'used-up', cls: gate.cls, attempts: count }
      : undefined;
  });
}

function nothingWritten(job: WriteJob, errors: readonly WriteFailure[]): boolean {
  return errors.every((error) => wroteNothing(job, error));
}

function stoppedEnd(job: WriteJob, end: Written, errors: readonly WriteFailure[]): Written {
  return end.kind === 'unowned' || end.kind === 'used-up'
    ? { ...end, unwritten: nothingWritten(job, errors) }
    : end;
}

type OwnedLabels =
  | { readonly stopped: Written }
  | { readonly stopped?: undefined; readonly labels: readonly string[] };

function ownedLabels(job: WriteJob): Op<OwnedLabels, TrackerError> {
  return op<{ errors: TrackerError }>('retry-owned-labels')(async (ctx) => {
    const stopped = await ctx.use(stopOf(job, false));
    if (stopped !== undefined) return { stopped };
    const { labels } = await ctx.use(job.d.tracker.issue(job.i.order.issue.number));
    return { labels };
  });
}

type SwapState = Written | 'add-target' | undefined;

function swapStateOf(
  effect: EffectOf<'swap-state-label'>,
  labels: readonly string[],
  sent: number,
): SwapState {
  const stages = labels.filter((label) => label.startsWith(STAGE));
  if (stages.length === 0) return 'add-target';
  if (stages.includes(`${STAGE}${effect.from}`)) return undefined;
  if (stages.includes(`${STAGE}${effect.to}`)) {
    return stages.length === 1 ? { kind: 'ok', receipt: {} } : undefined;
  }
  return {
    kind: 'used-up',
    cls: 'invalid-transition',
    attempts: sent,
    detail: `the label ${STAGE}${effect.from} is gone since the first try, so the swap is not sent again`,
  };
}

function swapMoved(job: WriteJob, sent: number): Op<SwapState> {
  return op('retry-swap-labels')(async (ctx) => {
    const { d, effect } = job;
    if (effect.kind !== 'swap-state-label') return ctx.use(stopOf(job, false));
    const read = await ctx.use(
      attempt(withBudget(() => ownedLabels(job), { budgets: d.budgets, wait: d.wait })),
    );
    if (read.kind === 'failed') {
      const { error } = read;
      return {
        kind: 'used-up',
        cls: error.class,
        attempts: sent,
        detail: detailOf(error),
        retryAfterMs: error.retryAfterMs,
      };
    }
    if (read.value.stopped !== undefined) return read.value.stopped;
    return swapStateOf(effect, read.value.labels, sent);
  });
}

function rerunMoved(job: WriteJob): Op<SwapState> {
  return op('retry-rerun-look')(async (ctx) => {
    const looked = await ctx.use(lookBack(job));
    if (looked.kind === 'unread') return looked;
    return looked.receipt === undefined
      ? await ctx.use(stopOf(job, false))
      : { kind: 'ok', receipt: looked.receipt };
  });
}

function beforeRetry(job: WriteJob, sent: number): Op<SwapState> {
  return job.effect.kind === 'rerun-verdict' ? rerunMoved(job) : swapMoved(job, sent);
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
    const state = first ? await ctx.use(stopOf(job, true)) : await ctx.use(beforeRetry(job, sent));
    if (state === undefined) return { write: writeEffect };
    return state === 'add-target' ? { write: targetLabel } : { end: state };
  });
}

export function writeRetrying(job: WriteJob, action: string): Op<Written, StateError> {
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    const errors: WriteFailure[] = [];
    let sent = 0;
    for (let first = true; ; first = false) {
      const next = await ctx.use(nextWrite(job, first, sent));
      if (next.end !== undefined) return stoppedEnd(job, next.end, errors);
      const tried = await ctx.use(attempt(next.write(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      errors.push(tried.error);
      sent = await ctx.use(sentCount(job, action, tried.error));
      const early = earlyEnd(job, tried.error, sent);
      if (early !== undefined) return early;
      const cls = classOf(tried.error);
      const settled =
        cls === 'ambiguous-write' ? await ctx.use(ambiguousEnd(job, sent)) : undefined;
      if (settled !== undefined) return settled;
      if (isSpent(job, tried.error, sent)) {
        return {
          kind: 'used-up',
          cls,
          attempts: sent,
          unwritten: nothingWritten(job, errors),
          detail: detailOf(tried.error),
          retryAfterMs: trackerOf(tried.error).retryAfterMs,
        };
      }
      await ctx.sleep(job.d.wait(trackerOf(tried.error), sent));
    }
  });
}
