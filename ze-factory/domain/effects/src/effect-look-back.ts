import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { FailureClass, PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import { readBack } from './effect-back.ts';
import { detailOf } from './effect-detail.ts';
import { rerunSeen } from './effect-failed-check.ts';
import type { WriteFailure, WriteJob } from './effect-types.ts';

export interface Unread {
  readonly kind: 'unread';
  readonly unreadable: FailureClass;
  readonly detail: string;
  readonly retryAfterMs: number | undefined;
}

export type Looked = { readonly kind: 'read'; readonly receipt: Receipt | undefined } | Unread;

const UNREAD_WHY = 'the read-back failed, so nothing is written again';

function unreadOf(error: TrackerError): Unread {
  return {
    kind: 'unread',
    unreadable: error.class,
    detail: `${UNREAD_WHY}: ${detailOf(error)}`,
    retryAfterMs: error.retryAfterMs,
  };
}

function unsureOf(unreadable: FailureClass, detail: string): Unread {
  return {
    kind: 'unread',
    unreadable,
    detail: `${UNREAD_WHY}: ${detail}`,
    retryAfterMs: undefined,
  };
}

function rerunLooked(job: WriteJob, pull: PullSnapshot): Looked {
  const { rerunHead = 'head of the success' } = job;
  const name = `PR #${String(pull.number)}`;
  if (pull.headSha !== rerunHead) {
    return unsureOf(
      'stale',
      `the head of ${name} is ${pull.headSha}, not the checked ${rerunHead}`,
    );
  }
  const seen = rerunSeen(pull.checks);
  if (seen === 'unproven') {
    return unsureOf(
      'unrecognized',
      `the checks of ${name} do not show whether Verdict started again`,
    );
  }
  return { kind: 'read', receipt: seen === 'landed' ? { pull: pull.number } : undefined };
}

function lookOnce(job: WriteJob): Op<Looked, WriteFailure> {
  return op<{ errors: WriteFailure }>('look-once')(async (ctx) => {
    const { d, effect, pull } = job;
    return effect.kind === 'rerun-verdict' && pull !== undefined
      ? rerunLooked(job, await ctx.use(d.tracker.pull(pull)))
      : { kind: 'read', receipt: await ctx.use(readBack(job)) };
  });
}

function isSpent(job: WriteJob, error: TrackerError, count: number): boolean {
  return error.refused !== undefined || count >= job.d.budgets[error.class];
}

export function isFinalStale(effect: ResultEffect, cls: FailureClass): boolean {
  return effect.kind === 'rerun-verdict' && cls === 'stale';
}

export function lookBack(job: WriteJob): Op<Looked> {
  return op('look-back')(async (ctx) => {
    for (let count = 1; ; count += 1) {
      const got = await ctx.use(attempt(lookOnce(job)));
      if (got.kind === 'ok') return got.value;
      const { error } = got;
      if (!(error instanceof TrackerError)) return { kind: 'read', receipt: undefined };
      if (isFinalStale(job.effect, error.class) || isSpent(job, error, count)) {
        return unreadOf(error);
      }
      await ctx.sleep(job.d.wait(error, count));
    }
  });
}

export function lookResumed(job: WriteJob, known: PullSnapshot | undefined): Op<Looked> {
  return op('look-resumed')(async (ctx) => {
    if (job.effect.kind !== 'rerun-verdict' || known === undefined) return ctx.use(lookBack(job));
    const looked = rerunLooked(job, known);
    const open = looked.kind === 'read' && looked.receipt === undefined;
    return open ? await ctx.use(lookBack(job)) : looked;
  });
}
