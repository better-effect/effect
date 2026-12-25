import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { LEASE_MS, TrackerError } from '@better-effect/zf-model';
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
  | {
      readonly kind: 'unreadable';
      readonly detail: string;
      readonly failure: FailureClass;
      readonly retryAfterMs?: number;
    };

type Unreadable = Extract<Snapshotted, { readonly kind: 'unreadable' }>;

export const RESET_LEASE_MARGIN_MS = 5 * 60_000;
export const RESET_WAIT_MAX_MS = LEASE_MS - RESET_LEASE_MARGIN_MS;
export const RESET_SLICE_MS = 5000;
const TRANSIENT: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export function unreadCauseOf(failure: FailureClass): string {
  return failure === 'rate-limited' ? failure : 'snapshot-unreadable';
}

export type SnapshotContext = Pick<
  PrepareContext,
  'tracker' | 'now' | 'signal' | 'log' | 'snapshotRetry' | 'leaseUntil'
>;

export type SnapshotAsk = Pick<Claimed, 'slot' | 'runId' | 'issue' | 'pull' | 'state'> & {
  readonly snapshot: Pick<Claimed['snapshot'], 'claimRefs'>;
};

function snapshotOnce(context: SnapshotContext, claimed: SnapshotAsk): Op<Snapshotted> {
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
        ...(error.retryAfterMs === undefined ? {} : { retryAfterMs: error.retryAfterMs }),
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

function leaseLeftMs(context: SnapshotContext): number {
  const end = Date.parse(context.leaseUntil?.() ?? '');
  return Number.isNaN(end) ? RESET_WAIT_MAX_MS : end - context.now() - RESET_LEASE_MARGIN_MS;
}

function resetMsOf(context: SnapshotContext, read: Unreadable, waited: number): number | undefined {
  const { retryAfterMs = 0 } = read;
  if (context.snapshotRetry === undefined || context.signal.aborted) return undefined;
  if (read.failure !== 'rate-limited' || retryAfterMs <= 0) return undefined;
  const left = Math.min(RESET_WAIT_MAX_MS - waited, leaseLeftMs(context));
  return retryAfterMs > left ? undefined : retryAfterMs;
}

function untilReset(context: SnapshotContext, wait: number): Op<void> {
  return op('order-snapshot-reset')(async (ctx) => {
    for (let left = wait; left > 0 && !context.signal.aborted; left -= RESET_SLICE_MS) {
      await ctx.sleep(Math.min(left, RESET_SLICE_MS));
    }
  });
}

export function snapshotOf(context: SnapshotContext, claimed: SnapshotAsk): Op<Snapshotted> {
  return op('order-snapshot')(async (ctx) => {
    let waited = 0;
    let attempt = 1;
    for (;;) {
      const read = await ctx.use(snapshotOnce(context, claimed));
      if (read.kind === 'read') return read;
      const reset = resetMsOf(context, read, waited);
      const wait = reset ?? waitMsOf(context, read.failure, attempt);
      if (wait < 0) return read;
      context.log?.event({
        slot: claimed.slot,
        runId: claimed.runId,
        event: 'order-snapshot-retry',
        detail: {
          read: read.detail,
          attempt,
          waitMs: wait,
          ...(reset === undefined ? {} : { until: 'reset' }),
        },
      });
      if (reset === undefined) {
        attempt += 1;
        await ctx.sleep(wait);
      } else {
        waited += reset;
        await ctx.use(untilReset(context, reset));
      }
    }
  });
}
