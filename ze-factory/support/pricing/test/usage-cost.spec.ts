import { describe, expect, it } from '@rstest/core';
import { parsePrices, usageCost } from '../src/index.ts';
import type { PriceTable } from '../src/index.ts';

function tableOf(): PriceTable {
  const table = parsePrices({
    checked: '2026-12-21',
    models: {
      'claude-sonnet-5-5': { input: 2, cachedInput: 0.1, output: 10 },
      'gpt-6-luna': {
        input: 0.1,
        cachedInput: 0.01,
        output: 0.5,
        longContext: { above: 272_000, input: 0.2, cachedInput: 0.02, output: 0.75 },
      },
    },
  });
  return table ?? { checked: '', models: {} };
}

describe('usage cost: unit tests generated from this BDD description: Given token counts and a table, When the cost is computed, Then it is the list price of the three counts, long-context rates apply over the threshold, a cost of the harness is never used, and a model with no row has no price', () => {
  it('[PRC-05] prices input, cached input and output at their rates, and 0 tokens at 0 (valid)', () => {
    expect(
      usageCost(tableOf(), {
        model: 'claude-sonnet-5-5',
        tokensIn: 40_211,
        tokensCached: 1_790_034,
        tokensOut: 12_965,
      }),
    ).toBeCloseTo(0.3890754, 9);
    expect(
      usageCost(tableOf(), {
        model: 'claude-sonnet-5-5',
        tokensIn: 0,
        tokensCached: 0,
        tokensOut: 0,
      }),
    ).toBe(0);
    expect(
      usageCost(tableOf(), { model: 'no-such-model', tokensIn: 0, tokensCached: 0, tokensOut: 0 }),
    ).toBe(0);
  });

  it('[PRC-06] takes the long-context rates for all three counts when the prompt is over the threshold, and not at the threshold (valid)', () => {
    expect(
      usageCost(tableOf(), {
        model: 'gpt-6-luna',
        tokensIn: 50_000,
        tokensCached: 250_000,
        tokensOut: 2000,
      }),
    ).toBeCloseTo(0.0165, 9);
    expect(
      usageCost(tableOf(), {
        model: 'gpt-6-luna',
        tokensIn: 22_000,
        tokensCached: 250_000,
        tokensOut: 2000,
      }),
    ).toBeCloseTo(0.0022 + 0.0025 + 0.001, 9);
  });

  it('[PRC-07] never uses a cost that the harness reports, also when it is large (valid)', () => {
    const event = {
      model: 'claude-sonnet-5-5',
      tokensIn: 1000,
      tokensCached: 0,
      tokensOut: 100,
      cost: 259.87,
    };
    expect(usageCost(tableOf(), event)).toBeCloseTo(0.003, 9);
  });

  it('[PRC-08] gives no price for a model with no row and for an empty model id (invalid)', () => {
    const counts = { tokensIn: 1000, tokensCached: 0, tokensOut: 100 };
    expect(usageCost(tableOf(), { model: 'gpt-7-test', ...counts })).toBeUndefined();
    expect(usageCost(tableOf(), { model: '', ...counts })).toBeUndefined();
  });
});
