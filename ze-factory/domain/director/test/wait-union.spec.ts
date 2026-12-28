import { describe, expect, it } from '@rstest/core';
import { waitUnion } from '../src/wait-union.ts';

describe('the union of waits: unit tests generated from this BDD description: Given waits of jobs that run beside each other, When each wait is added, Then waits that are apart add their full length (WUN-01), a wait that overlaps adds only its new part (WUN-02), and a wait inside a known one or of no length adds nothing (WUN-03)', () => {
  it('[WUN-01] waits that are apart add their full length (valid)', () => {
    const added = waitUnion();
    expect([added(0, 10), added(20, 25)]).toStrictEqual([10, 5]);
  });

  it('[WUN-02] a wait that overlaps one or two known waits adds only its new part (valid)', () => {
    const added = waitUnion();
    expect([added(0, 10), added(20, 30), added(5, 25)]).toStrictEqual([10, 10, 10]);
  });

  it('[WUN-03] a wait inside a known wait and a wait of no length add nothing (exceptional)', () => {
    const added = waitUnion();
    expect([added(0, 10), added(2, 8), added(50, 50)]).toStrictEqual([10, 0, 0]);
  });
});
