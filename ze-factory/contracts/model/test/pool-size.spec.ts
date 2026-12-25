import { describe, expect, it } from '@rstest/core';
import type { AnswerLine } from '../src/model.ts';
import { AUTO_SIZE, poolSizeOf } from '../src/pool-size.ts';

function team(...workers: readonly number[]): { readonly lines: readonly AnswerLine[] } {
  return {
    lines: workers.map((count) => ({
      harness: 'claude',
      model: 'claude-opus-5-6',
      workers: count,
    })),
  };
}

describe('pool size: unit tests generated from this BDD description: Given the size of a pool in the config and the lines of the team, When the runner needs a number, Then a number is kept as it is, the word auto gives half of the workers of all lines, rounded up, and a team with no worker gives 0', () => {
  it('[PSZ-01] a number is kept for each team, also 0 (valid)', () => {
    for (const size of [0, 6, 12]) expect(poolSizeOf(size, team(20, 24))).toBe(size);
  });

  it('[PSZ-02] auto follows the workers of all lines and rounds up (valid)', () => {
    expect(poolSizeOf(AUTO_SIZE, team(2, 20, 10, 5, 2, 5))).toBe(22);
    expect(poolSizeOf(AUTO_SIZE, team(3))).toBe(2);
    expect(poolSizeOf(AUTO_SIZE, team(1))).toBe(1);
  });

  it('[PSZ-03] auto gives 0 for a team with no line or no worker (exceptional)', () => {
    expect(poolSizeOf(AUTO_SIZE, team())).toBe(0);
    expect(poolSizeOf(AUTO_SIZE, team(0, 0))).toBe(0);
  });
});
