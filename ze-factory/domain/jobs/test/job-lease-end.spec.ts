import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { LEASE_MS, isLive, leasesOf } from '../src/job-lease.ts';
import { leaseComment } from '../src/testkit/job-rig.ts';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';

function source(name: string): string {
  return readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
}

describe('job lease end: unit tests generated from this BDD description: Given a job lease with its lease-until and its last edit, When it is judged at a time, Then it is live only before the earlier of lease-until and the last edit plus two leases, and the job files take that end from the pick', () => {
  it('[JLS-55][regression] a job lease is live one millisecond before lease-until or the cap and not at it, and not live with an unreadable time (valid, invalid)', () => {
    const [lease] = leasesOf(
      [
        leaseComment({
          id: 1,
          job: 'sweep',
          holder: 'octo/lap/lap-sweep',
          leaseUntil: isoOf(SAMPLE_TIME + LEASE_MS),
        }),
      ],
      SAMPLE_SWEEP_LOG,
      SAMPLE_TIME,
    );
    expect(lease).toBeDefined();
    if (lease === undefined) return;
    const until = Date.parse(lease.leaseUntil);
    const cap = Date.parse(lease.updatedAt) + 2 * LEASE_MS;
    const far = { ...lease, leaseUntil: '2099-01-01T00:00:00Z' };
    expect([
      isLive(lease, until - 1),
      isLive(lease, until),
      isLive(far, cap - 1),
      isLive(far, cap),
      isLive({ ...lease, leaseUntil: 'soon' }, SAMPLE_TIME),
      isLive({ ...lease, updatedAt: 'yesterday' }, SAMPLE_TIME),
    ]).toStrictEqual([true, false, true, false, false, false]);
  });

  it('[JLS-56] the job lease and the lease read take the end of a lease from the lease entry of the pick (valid)', () => {
    const entry = "from '@better-effect/tools-pick/lease'";
    const lease = source('job-lease.ts');
    expect([
      lease.includes(entry),
      lease.includes('LEASE_CAP_FACTOR'),
      source('lease-read.ts').includes(entry),
    ]).toStrictEqual([true, false, true]);
  });
});
