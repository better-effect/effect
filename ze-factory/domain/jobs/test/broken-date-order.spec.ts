import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { leasesOf, newestLease, olderLease } from '../src/job-lease.ts';
import type { JobLease } from '../src/job-lease.ts';
import { logLines } from '../src/job-order.ts';
import { inMinutes, leaseComment } from '../src/testkit/job-rig.ts';

const NOW_ISO = isoOf(SAMPLE_TIME);
const HOLDER = 'octo/mbp/mbp-sweep';

function comment(id: number, createdAt: string, holder = HOLDER): TrackerComment {
  return leaseComment({
    id,
    job: 'sweep',
    holder,
    leaseUntil: inMinutes(id),
    createdAt,
    updatedAt: NOW_ISO,
  });
}

function lease(id: number, createdAt: string, holder = HOLDER): JobLease {
  const [found] = leasesOf([comment(id, createdAt, holder)], SAMPLE_SWEEP_LOG, SAMPLE_TIME);
  return found ?? panic(new Error('no lease'));
}

describe('the jobs order log lines and leases from old to new', () => {
  it('[OFJ-01] a log line with a date that cannot be read comes first', () => {
    const readable = comment(1, NOW_ISO);
    const broken = comment(2, 'broken');
    expect(logLines([readable, broken], SAMPLE_TIME)).toStrictEqual([
      { at: 'broken', author: 'octo', line: broken.body },
      { at: NOW_ISO, author: 'octo', line: readable.body },
    ]);
  });

  it('[OFJ-02] a lease with a date that cannot be read is never newer than a readable one, in both source orders', () => {
    const readable = lease(4, NOW_ISO);
    const broken = lease(9, 'broken');
    expect(newestLease([broken, readable], 'sweep')).toBe(readable);
    expect(newestLease([readable, broken], 'sweep')).toBe(readable);
  });

  it('[OFJ-03] [regression] at one time the lower id is the older lease, and of two equal leases the first stays the newest', () => {
    const low = lease(3, NOW_ISO);
    const high = lease(8, NOW_ISO);
    expect(olderLease(low, high)).toBe(true);
    expect(olderLease(high, low)).toBe(false);
    const first = lease(5, NOW_ISO);
    const second = lease(5, NOW_ISO, 'octo/lin/lin-sweep');
    expect(newestLease([first, second], 'sweep')).toBe(first);
  });
});
