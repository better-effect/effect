import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass, ItemSnapshot, QueueState } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { PrepareContext } from './order-build.ts';
import { readSnapshot } from './snapshot.ts';
import type { SnapshotUnreadable } from './snapshot.ts';

export type Snapshotted =
  | {
      readonly kind: 'read';
      readonly snapshot: ItemSnapshot;
      readonly queue: QueueState | undefined;
    }
  | { readonly kind: 'unreadable'; readonly detail: string; readonly failure: FailureClass };

const TRANSIENT: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export function unreadCauseOf(failure: FailureClass): string {
  return failure === 'rate-limited' ? failure : 'snapshot-unreadable';
}

export type SnapshotContext = Pick<
  PrepareContext,
  'tracker' | 'now' | 'signal' | 'log' | 'snapshotRetry'
>;

function snapshotOnce(context: SnapshotContext, claimed: Claimed): Op<Snapshotted> {
  return recover(
    map(
      readSnapshot(context.tracker, {
        issue: claimed.issue,
        pull: claimed.pull,
        state: claimed.state,
        claimRefs: claimed.snapshot.claimRefs,
        now: context.now(),
      }),
      (view): Snapshotted => ({ kind: 'read', snapshot: view.snapshot, queue: view.queue }),
    ),
    {
      SnapshotUnreadable: (error: SnapshotUnreadable): Snapshotted => ({
        kind: 'unreadable',
        detail: `${error.read}: ${error.failure}`,
        failure: error.failure,
      }),
    },
  );
}

function waitMsOf(context: SnapshotContext, failure: FailureClass, attempt: number): number {
  const retry = context.snapshotRetry;
  if (retry === undefined || !TRANSIENT.includes(failure)) return -1;
  if (attempt >= retry.budgets[failure] || context.signal.aborted) return -1;
  const error = new TrackerError({
    message: `order snapshot: ${failure}`,
    class: failure,
    status: undefined,
    write: false,
  });
  return Math.max(0, retry.wait(error, attempt));
}

export function snapshotOf(context: SnapshotContext, claimed: Claimed): Op<Snapshotted> {
  return op('order-snapshot')(async (ctx) => {
    for (let attempt = 1; ; attempt += 1) {
      const read = await ctx.use(snapshotOnce(context, claimed));
      if (read.kind === 'read') return read;
      const wait = waitMsOf(context, read.failure, attempt);
      if (wait < 0) return read;
      context.log?.event({
        slot: claimed.slot,
        runId: claimed.runId,
        event: 'order-snapshot-retry',
        detail: { read: read.detail, attempt, waitMs: wait },
      });
      await ctx.sleep(wait);
    }
  });
}
