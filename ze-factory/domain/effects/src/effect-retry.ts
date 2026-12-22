import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteFailure, WriteJob } from './effect-types.ts';
import { readBack } from './effect-back.ts';
import { ownershipGate } from './effect-own.ts';
import { writeEffect } from './effect-write.ts';
import { defectOf, GIT_CLASS } from './git-words.ts';

import type { StateError, FailureClass, WorkState } from '@better-effect/zf-model';

export type Written =
  | { readonly kind: 'ok'; readonly receipt: Receipt }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'defect'; readonly cause: string }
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

export function writeRetrying(job: WriteJob, action: string): Op<Written, StateError> {
  const issue = job.i.order.issue.number;
  return op<{ errors: StateError }>('write-retrying')(async (ctx) => {
    for (;;) {
      const count = await ctx.use(job.d.attempts.count(issue, action));
      const tried = await ctx.use(attempt(writeEffect(job)));
      if (tried.kind === 'ok') return { kind: 'ok', receipt: tried.value };
      const defect = defectOfFailure(tried.error);
      if (defect !== undefined) return { kind: 'defect', cause: defect };
      const cls = classOf(tried.error);
      if (cls === 'ambiguous-write') {
        const back = await ctx.use(attempt(readBack(job)));
        if (back.kind === 'ok' && back.value !== undefined)
          return { kind: 'ok', receipt: back.value };
        const gate = await ctx.use(ownershipGate(job.d, job.i.run));
        if (gate.kind === 'lost') return { kind: 'lost', holderState: gate.holderState };
        if (gate.kind === 'unknown-used-up') {
          return { kind: 'used-up', cls: gate.cls, attempts: count };
        }
      }
      if (count >= job.d.budgets[cls]) return { kind: 'used-up', cls, attempts: count };
      await ctx.sleep(job.d.wait(trackerOf(tried.error), count));
    }
  });
}
