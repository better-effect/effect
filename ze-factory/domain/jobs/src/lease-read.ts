import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { LEASE_MS, isoOf, tried } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { LEASE_CAP_FACTOR } from '@better-effect/zf-process-rules';
import { leasesOf } from './job-lease.ts';
import type { JobLease, LeaseMemory, LeasePorts } from './job-lease.ts';

export const LEASE_READ_TTL_MS = 30_000;
export const LEASE_READ_WINDOW_MS = (LEASE_CAP_FACTOR + 1) * LEASE_MS;

function fresh(at: number, now: number): boolean {
  return now >= at && now - at < LEASE_READ_TTL_MS;
}

export function forget(memory: LeaseMemory): void {
  memory.reads.clear();
}

export function readLeases(
  ports: LeasePorts,
  memory: LeaseMemory,
  issues: readonly number[],
  now: number,
): Op<readonly JobLease[], TrackerError> {
  return op<{ errors: TrackerError }>('lease-read')(async (ctx) => {
    const found: JobLease[] = [];
    for (const issue of new Set(issues)) {
      const cached = memory.reads.get(issue);
      if (cached !== undefined && fresh(cached.at, now)) {
        found.push(...cached.leases);
        continue;
      }
      const since = isoOf(now - LEASE_READ_WINDOW_MS);
      const read = await ctx.use(tried(ports.tracker.comments(issue, since)));
      if (!read.ok) return ctx.fail(read.error);
      const leases = leasesOf(read.value, issue, now);
      memory.reads.set(issue, { at: now, leases });
      found.push(...leases);
    }
    return found;
  });
}

export function openLog(
  ports: LeasePorts,
  memory: LeaseMemory,
  now: number,
): Op<number | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('lease-open-log')(async (ctx) => {
    if (memory.log !== undefined && fresh(memory.log.at, now)) return memory.log.issue;
    const open = await ctx.use(tried(ports.tracker.sweepLog()));
    if (!open.ok) return ctx.fail(open.error);
    if (open.value === undefined) return undefined;
    memory.log = { at: now, issue: open.value.number };
    return open.value.number;
  });
}
