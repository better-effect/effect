import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import { readBack } from './effect-back.ts';
import { detailOf } from './effect-detail.ts';
import type { WriteJob } from './effect-types.ts';

export interface Unread {
  readonly kind: 'unread';
  readonly unreadable: FailureClass;
  readonly detail: string;
  readonly retryAfterMs: number | undefined;
}

export type Looked = { readonly kind: 'read'; readonly receipt: Receipt | undefined } | Unread;

function unreadOf(error: TrackerError): Unread {
  return {
    kind: 'unread',
    unreadable: error.class,
    detail: `the read-back failed, so nothing is written again: ${detailOf(error)}`,
    retryAfterMs: error.retryAfterMs,
  };
}

function isSpent(job: WriteJob, error: TrackerError, count: number): boolean {
  return error.refused !== undefined || count >= job.d.budgets[error.class];
}

export function lookBack(job: WriteJob): Op<Looked> {
  return op('look-back')(async (ctx) => {
    for (let count = 1; ; count += 1) {
      const got = await ctx.use(attempt(readBack(job)));
      if (got.kind === 'ok') return { kind: 'read', receipt: got.value };
      const { error } = got;
      if (!(error instanceof TrackerError)) return { kind: 'read', receipt: undefined };
      if (isSpent(job, error, count)) return unreadOf(error);
      await ctx.sleep(job.d.wait(error, count));
    }
  });
}
