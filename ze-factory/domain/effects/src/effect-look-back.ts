import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { FailureClass, PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import { itemMarkersOf } from '@better-effect/zf-process-rules';
import type { Receipt } from '@better-effect/zf-state';
import { readBack } from './effect-back.ts';
import { detailOf } from './effect-detail.ts';
import { rerunSeen, resendProblem } from './effect-failed-check.ts';
import type { Gathered } from './effect-gather.ts';
import type { EffectDeps, WriteFailure, WriteJob } from './effect-types.ts';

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

export function rerunLooked(job: WriteJob, pull: PullSnapshot): Looked {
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

export function markersLooked(job: WriteJob, markers: Gathered['markers']): Looked {
  const { i, index, rerunHead = 'head of the success' } = job;
  const why = resendProblem(markers, i.result.effects.slice(0, index), rerunHead);
  return why === undefined ? { kind: 'read', receipt: undefined } : unsureOf('stale', why);
}

function approvalLooked(job: WriteJob, pull: number): Op<Looked, TrackerError> {
  return op<{ errors: TrackerError }>('look-at-approval')(async (ctx) => {
    const { tracker } = job.d;
    const issueComments = await ctx.use(tracker.comments(job.i.order.issue.number));
    const pullComments = await ctx.use(tracker.comments(pull));
    return markersLooked(job, itemMarkersOf({ issueComments, pullComments }));
  });
}

function lookOnce(job: WriteJob): Op<Looked, WriteFailure> {
  return op<{ errors: WriteFailure }>('look-once')(async (ctx) => {
    const { d, effect, pull } = job;
    if (effect.kind !== 'rerun-verdict' || pull === undefined) {
      return { kind: 'read', receipt: await ctx.use(readBack(job)) };
    }
    const looked = rerunLooked(job, await ctx.use(d.tracker.pull(pull)));
    const open = looked.kind === 'read' && looked.receipt === undefined;
    return open ? await ctx.use(approvalLooked(job, pull)) : looked;
  });
}

function isSpent(job: WriteJob, error: TrackerError, count: number): boolean {
  return error.refused !== undefined || count >= job.d.budgets[error.class];
}

export function isFinalStale(effect: ResultEffect, cls: FailureClass): boolean {
  return effect.kind === 'rerun-verdict' && cls === 'stale';
}

export function staleOnce(d: EffectDeps): EffectDeps {
  return { ...d, budgets: { ...d.budgets, stale: 1 } };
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
