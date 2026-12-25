import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  isLive,
  twinOf,
  leaseEnd,
  leasesOf,
  lineFor,
  newestLease,
  olderLease,
} from './job-lease.ts';
import { forget, readLeases } from './lease-read.ts';
import type { LeaseMemory, LeasePorts, LeaseSelf } from './job-lease.ts';
import { isoOf, isUnsent, tried } from '@better-effect/zf-model';
import { LEASE_WINDOW_MS } from './job-lease.ts';

export type Confirmed = 'mine' | 'held' | 'vendor' | 'unread';

export type LeasePosted =
  | { readonly kind: 'posted'; readonly id: number }
  | { readonly kind: 'failed'; readonly unsent: boolean };

export interface PostInput {
  readonly self: LeaseSelf;
  readonly issue: number;
  readonly now: number;
  readonly run: string | undefined;
}

export function postLease(
  ports: LeasePorts,
  memory: LeaseMemory,
  input: PostInput,
): Op<LeasePosted> {
  return op('lease-post')(async (ctx): Promise<LeasePosted> => {
    const { self, issue, now } = input;
    const leaseUntil = leaseEnd(now);
    const posted = await ctx.use(
      tried(ports.tracker.postComment(issue, lineFor(self, { leaseUntil, run: input.run }))),
    );
    if (posted.ok) return { kind: 'posted', id: posted.value.id };
    ports.log.event({
      slot: self.slot,
      event: 'lease-post-failed',
      detail: { class: posted.error.class, why: posted.error.message },
    });
    if (posted.error.class !== 'ambiguous-write') {
      return { kind: 'failed', unsent: isUnsent(posted.error) };
    }
    forget(memory);
    const read = await ctx.use(tried(ports.tracker.comments(issue, isoOf(now - LEASE_WINDOW_MS))));
    if (!read.ok) return { kind: 'failed', unsent: false };
    const found = leasesOf(read.value, issue, now).find(
      (lease) =>
        lease.holder === self.agentId && lease.job === self.job && lease.leaseUntil === leaseUntil,
    );
    return found === undefined
      ? { kind: 'failed', unsent: false }
      : { kind: 'posted', id: found.id };
  });
}

export function confirmLease(
  ports: LeasePorts,
  memory: LeaseMemory,
  input: {
    readonly self: LeaseSelf;
    readonly id: number;
    readonly issue: number;
    readonly now: number;
  },
): Op<Confirmed> {
  return op('lease-confirm')(async (ctx) => {
    const { self, id, now } = input;
    forget(memory);
    const read = await ctx.use(tried(readLeases(ports, memory, [input.issue], now)));
    if (!read.ok) return 'unread';
    const leases = read.value;
    const newest = newestLease(leases, self.job);
    if (newest !== undefined && newest.id !== id && isLive(newest, now)) return 'held';
    const own = leases.find(
      (lease) =>
        lease.id === id &&
        lease.holder === self.agentId &&
        lease.job === self.job &&
        isLive(lease, now),
    );
    if (own === undefined) return 'unread';
    const twin = twinOf(leases, self, now);
    return twin !== undefined && olderLease(twin, own) ? 'vendor' : 'mine';
  });
}
