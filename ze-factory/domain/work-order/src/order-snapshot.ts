import { map, recover } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import type { ItemSnapshot, QueueState } from '@better-effect/zf-model';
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
  | { readonly kind: 'unreadable'; readonly detail: string };

export function snapshotOf(context: PrepareContext, claimed: Claimed): Op<Snapshotted> {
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
      }),
    },
  );
}
