import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, GitError, TrackerError, withBudget } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteFailure, WriteJob } from './effect-types.ts';
import { readBack } from './effect-back.ts';
import { STAGE } from './effect-kinds.ts';
import type { Back, Out } from './effect-kinds.ts';
import { ownershipGate } from './effect-own.ts';
import { writeEffect } from './effect-write.ts';
import { CONTENT_REFUSED_WORD, defectOf, GIT_CLASS } from './git-words.ts';

import type { StateError, FailureClass, WorkState } from '@better-effect/zf-model';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'defect'; readonly cause: string }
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

function ownerLost(job: WriteJob, count: number): Op<Written | undefined> {
  return op('retry-owner')(async (ctx) => {
    const gate = await ctx.use(ownershipGate(job.d, job.i.run));
    if (gate.kind === 'lost') return { kind: 'lost', holderState: gate.holderState };
    return gate.kind === 'unknown-used-up'
      ? { kind: 'used-up', cls: gate.cls, attempts: count }
      : undefined;
  });
}

type AfterWait = Written | 'add-target' | undefined;

function swapMoved(job: WriteJob, count: number): Op<AfterWait> {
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

function changedInWait(job: WriteJob, count: number): Op<AfterWait> {
  return op('retry-after-wait')(
    async (ctx) => (await ctx.use(ownerLost(job, count))) ?? ctx.use(swapMoved(job, count)),
  );
}

export interface WriteCalls {
  readonly write: (job: WriteJob) => Out;
  readonly back: (job: WriteJob) => Back;
}

const EFFECT_CALLS: WriteCalls = Object.freeze({ write: writeEffect, back: readBack });

export type Looked =
  | { readonly kind: 'read'; readonly receipt: Receipt | undefined }
  | Extract<Written, { kind: 'used-up' }>;

export function lookBack(job: WriteJob, back: WriteCalls['back'] = readBack): Op<Looked> {
  return op('look-back')(async (ctx) => {
    for (let count = 1; ; count += 1) {
      const got = await ctx.use(attempt(back(job)));
      if (got.kind === 'ok') return { kind: 'read', receipt: got.value };
      const { error } = got;
      if (!(error instanceof TrackerError)) return { kind: 'read', receipt: undefined };
      if (count >= job.d.budgets[error.class]) {
        const detail = `the read-back failed, so nothing is written again: ${detailOf(error)}`;
        return { kind: 'used-up', cls: error.class, attempts: count, detail };
      }
      await ctx.sleep(job.d.wait(error, count));
    }
  });
}

function afterLostAnswer(job: WriteJob, count: number, calls: WriteCalls): Op<Written | undefined> {
  return op('retry-lost-answer')(async (ctx) => {
    const looked = await ctx.use(lookBack(job, calls.back));
    if (looked.kind === 'used-up') return looked;
    return looked.receipt === undefined
      ? ctx.use(ownerLost(job, count))
      : { kind: 'ok', receipt: looked.receipt };
  });
}

export function writeRetrying(
  job: WriteJob,
  action: string,
  calls: WriteCalls = EFFECT_CALLS,
): Op<Written, StateError> {
  const issue = job.i.order.issue.number;
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    let { write } = calls;
    for (;;) {
      const count = await ctx.use(job.d.attempts.count(issue, action));
      const tried = await ctx.use(attempt(write(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      const early = earlyEnd(tried.error);
      if (early !== undefined) return early;
      const cls = classOf(tried.error);
      if (cls === 'ambiguous-write') {
        const settled = await ctx.use(afterLostAnswer(job, count, calls));
        if (settled !== undefined) return settled;
      }
      if (count >= job.d.budgets[cls]) {
        return { kind: 'used-up', cls, attempts: count, detail: detailOf(tried.error) };
      }
      await ctx.sleep(job.d.wait(trackerOf(tried.error), count));
      const changed = await ctx.use(changedInWait(job, count));
      if (changed !== undefined && changed !== 'add-target') return changed;
      write = changed === 'add-target' ? targetLabel : calls.write;
    }
  });
}
