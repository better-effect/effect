import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import { gate, whyOf } from './support/gate-bench.ts';

const OTHER = 'd'.repeat(40);

describe('the head of the gates: unit tests generated from this BDD description: Given a worktree head that changes while the gates run, When the runner reads the head between the gates, Then the gate that ran gets a head-moved follow-up that names both heads (GHM-01), and a head that stays gives a pass with that head (GHM-02)', () => {
  it('[GHM-01] a head that moves while a gate runs is a follow-up of that gate that names both heads (invalid)', async () => {
    const { result } = await gate({
      tweak: (git) => {
        let calls = 0;
        return {
          ...git,
          head: () =>
            op('head-moves')(async () => {
              calls += 1;
              return Promise.resolve(calls > 1 ? OTHER : FAKE_SHA);
            }),
        };
      },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-tree' });
    expect(whyOf(result)).toBe(
      `The worktree head moved while the gate ran: ${FAKE_SHA.slice(0, 7)} to ${OTHER.slice(0, 7)}. Stop every process that still commits, commit your work, then write the result again.`,
    );
  });

  it('[GHM-02] a head that stays gives a pass with that head (valid)', async () => {
    const { result } = await gate();
    expect(result).toMatchObject({ kind: 'pass', head: FAKE_SHA });
  });
});
