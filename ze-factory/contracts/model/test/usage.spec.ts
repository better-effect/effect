import { describe, expect, it } from '@rstest/core';
import { costText, gapUsage, noSessionUsage, reportedUsage } from '../src/index.ts';

const PRICE = '2026-12-21';

describe('usage: unit tests generated from this BDD description: Given counts, a gap or a cost, When a usage is made or its cost printed, Then tokens is the sum of the three counts, a gap holds unknown counts with its reason, no-session holds zeros, and a cost prints with four decimals', () => {
  it('[ADUS-01] a reported usage holds the three counts, their sum, the cost and the price date (valid)', () => {
    expect(
      reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 0.12345, PRICE),
    ).toStrictEqual({
      tokens: 6,
      tokensIn: 1,
      tokensCached: 2,
      tokensOut: 3,
      cost: 0.12345,
      price: PRICE,
      usage: 'reported',
      unpriced: [],
    });
    const side = [{ model: 'codex-auto-review', tokens: 9 }];
    expect(
      reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 0.5, PRICE, side).unpriced,
    ).toStrictEqual(side);
    expect(
      reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 'unpriced', PRICE).cost,
    ).toBe('unpriced');
  });

  it('[ADUS-02] a usage of a run with no session holds zeros, a cost of 0 and the word no-session (valid)', () => {
    expect(noSessionUsage(PRICE)).toStrictEqual({
      tokens: 0,
      tokensIn: 0,
      tokensCached: 0,
      tokensOut: 0,
      cost: 0,
      price: PRICE,
      usage: 'no-session',
      unpriced: [],
    });
  });

  it('[ADUS-03] a gap holds unknown counts and its reason, for each reason (invalid)', () => {
    for (const gap of ['no-telemetry', 'no-slot', 'harness-reports-none'] as const) {
      expect(gapUsage(gap, 'unknown')).toStrictEqual({
        tokens: 'unknown',
        tokensIn: 'unknown',
        tokensCached: 'unknown',
        tokensOut: 'unknown',
        cost: 'unknown',
        price: 'unknown',
        usage: gap,
        unpriced: [],
      });
    }
  });

  it('[ADUS-04] a cost prints with four decimals, the word unpriced stays, and a number that is no cost prints unknown (exceptional)', () => {
    expect(costText(0)).toBe('0.0000');
    expect(costText(0.38907)).toBe('0.3891');
    expect(costText('unpriced')).toBe('unpriced');
    expect(costText('unknown')).toBe('unknown');
    expect(costText(Number.NaN)).toBe('unknown');
    expect(costText(-1)).toBe('unknown');
  });
});
