import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { Receipt } from '@better-effect/zf-state/internal/effect-ledger.ts';
import type { WriteFailure, WriteJob } from './effect-types.ts';
import { readBack } from './effect-back.ts';
import { writeEffect } from './effect-write.ts';

import { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { FailureClass } from '@better-effect/zf-model/internal/model.ts';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'used-up'; readonly cls: FailureClass; readonly attempts: number };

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
  return error.message === 'remote-moved' ? 'stale' : 'outage';
}

function trackerOf(error: WriteFailure): TrackerError {
  return error instanceof TrackerError
    ? error
    : new TrackerError({ message: error.message, class: 'outage', status: undefined, write: true });
}

export function writeRetrying(job: WriteJob, action: string): Op<Written, StateError> {
  const issue = job.i.order.issue.number;
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    for (;;) {
      const count = await ctx.use(job.d.attempts.count(issue, action));
      const tried = await ctx.use(attempt(writeEffect(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      const cls = classOf(tried.error);
      if (cls === 'ambiguous-write') {
        const back = await ctx.use(attempt(readBack(job)));
        if (back.kind === 'ok' && back.value !== undefined)
          return { kind: 'ok', receipt: back.value };
      }
      if (count >= job.d.budgets[cls]) return { kind: 'used-up', cls, attempts: count };
      await ctx.sleep(job.d.wait(trackerOf(tried.error), count));
    }
  });
}
