import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { leaseEndOf } from '../src/lease.ts';

const EDITED = '2026-12-12T20:00:00.000Z';
const MIN = 60_000;
const LEASE = 30 * MIN;
const CAP = Date.parse(EDITED) + 2 * LEASE;

function iso(time: number): string {
  return new Date(time).toISOString();
}

describe('lease end: unit tests generated from this BDD description: Given a claim with its lease-until, its last edit and the lease length, When the end of its lease is read, Then it is the earlier of lease-until and the last edit plus two leases', () => {
  it('[LEND-01] lease-until ends the lease when it is one millisecond before the cap (valid)', () => {
    expect(leaseEndOf({ leaseUntil: iso(CAP - 1), editedAt: EDITED, leaseMs: LEASE })).toBe(
      CAP - 1,
    );
  });

  it('[LEND-02] the cap of two leases ends the lease when lease-until is later, and it follows the lease length (valid)', () => {
    const leaseUntil = iso(CAP + 1);
    expect([
      leaseEndOf({ leaseUntil, editedAt: EDITED, leaseMs: LEASE }),
      leaseEndOf({ leaseUntil, editedAt: EDITED, leaseMs: 10 * MIN }),
    ]).toStrictEqual([CAP, Date.parse(EDITED) + 20 * MIN]);
  });

  it('[LEND-03] an unreadable or empty lease-until or edit time gives NaN (exceptional)', () => {
    const times = [
      { leaseUntil: 'soon', editedAt: EDITED },
      { leaseUntil: '', editedAt: EDITED },
      { leaseUntil: iso(CAP), editedAt: 'yesterday' },
      { leaseUntil: iso(CAP), editedAt: '' },
    ];
    expect(times.map((each) => leaseEndOf({ ...each, leaseMs: LEASE }))).toStrictEqual([
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
    ]);
  });

  it('[LEND-04] the pick takes the end of a lease from lease.ts and holds no factor of its own (valid)', () => {
    const text = readFileSync(new URL('../src/choose.ts', import.meta.url), 'utf8');
    expect([text.includes("from './lease.ts'"), text.includes('LEASE_CAP_FACTOR')]).toStrictEqual([
      true,
      false,
    ]);
  });
});
