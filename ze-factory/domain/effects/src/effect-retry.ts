import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, GitError, isUnsent, TrackerError } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteFailure, WriteJob } from './effect-types.ts';
import { detailOf } from './effect-detail.ts';
import { readBack } from './effect-back.ts';
import { ownershipGate, unknownCauseOf } from './effect-own.ts';
import { ownerNow } from './effect-recheck.ts';
import { isLeftStage, writeEffect } from './effect-write.ts';
import { CONTENT_REFUSED_WORD, defectOf, GIT_CLASS } from './git-words.ts';

import type { StateError, FailureClass, WorkState } from '@better-effect/zf-model';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'defect'; readonly cause: string }
  | { readonly kind: 'unowned'; readonly cause: string; readonly unwritten?: boolean }
  | { readonly kind: 'content-refused'; readonly why: string }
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
  if (!(error instanceof GitError) || error.message !== CONTENT_REFUSED_WORD) return undefined;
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

function earlyEnd(error: WriteFailure, sent: number): Written | undefined {
  if (isLeftStage(error)) return { kind: 'used-up', cls: 'stale', attempts: sent };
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
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    const errors: WriteFailure[] = [];
    for (let first = true; ; first = false) {
      const stopped = await ctx.use(stopOf(job, first));
      const unwritten = errors.every((error) => wroteNothing(job, error));
      if (stopped !== undefined) {
        return stopped.kind === 'unowned' ? { ...stopped, unwritten } : stopped;
      }
      const tried = await ctx.use(attempt(writeEffect(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      errors.push(tried.error);
      const count = await ctx.use(sentCount(job, action, tried.error));
      const early = earlyEnd(tried.error, count);
      if (early !== undefined) return early;
      const cls = classOf(tried.error);
      const settled =
        cls === 'ambiguous-write' ? await ctx.use(ambiguousEnd(job, count)) : undefined;
      if (settled !== undefined) return settled;
      if (isSpent(job, tried.error, count)) {
        return {
          kind: 'used-up',
          cls,
          attempts: count,
          unwritten: errors.every((error) => wroteNothing(job, error)),
          detail: detailOf(tried.error),
          retryAfterMs: trackerOf(tried.error).retryAfterMs,
        };
      }
      await ctx.sleep(job.d.wait(trackerOf(tried.error), count));
    }
  });
}
