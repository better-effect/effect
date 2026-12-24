import { describe, expect, it } from '@rstest/core';
import { parsePrices, usageCost } from '../src/index.ts';
import type { PriceTable } from '../src/index.ts';

function tableOf(): PriceTable {
  const table = parsePrices({
    checked: '2026-12-21',
    models: {
      'claude-sonnet-5-5': { input: 2, cachedInput: 0.1, output: 10 },
      'claude-writer': {
        input: 2,
        cacheWrite: 2.5,
        cachedInput: 0.1,
        output: 10,
        longContext: { above: 100_000, input: 4, cachedInput: 0.2, output: 20 },
      },
      'grok-4.7': {
        input: 2,
        cachedInput: 0.5,
        output: 6,
        longContext: { above: 199_999, input: 4, cachedInput: 1, output: 12 },
      },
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

describe('usage cost: unit tests generated from this BDD description: Given token counts and a table, When the cost is computed, Then it is the list price of the three counts, long-context rates apply over the threshold for the average prompt of the requests that an event sums, a cost of the harness is never used, and a model with no row has no price', () => {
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

  it('[PRC-13] prices the cache writes inside the input count at the cache-write rate when the row has it (valid)', () => {
    expect(
      usageCost(tableOf(), {
        model: 'claude-writer',
        tokensIn: 10_000,
        tokensCacheWrite: 4000,
        tokensCached: 20_000,
        tokensOut: 1000,
      }),
    ).toBeCloseTo((6000 * 2 + 4000 * 2.5 + 20_000 * 0.1 + 1000 * 10) / 1_000_000, 12);
  });

  it('[PRC-14] prices the cache writes as fresh input when the row has no cache-write rate or the tier has none (valid)', () => {
    const counts = { tokensIn: 10_000, tokensCacheWrite: 4000, tokensCached: 0, tokensOut: 0 };
    expect(usageCost(tableOf(), { model: 'claude-sonnet-5-5', ...counts })).toBeCloseTo(0.02, 12);
    expect(
      usageCost(tableOf(), { model: 'claude-writer', ...counts, tokensCached: 100_000 }),
    ).toBeCloseTo((10_000 * 4 + 100_000 * 0.2) / 1_000_000, 12);
  });

  it('[PRC-15] never prices more cache writes than the input count holds, and a negative count as none (exceptional)', () => {
    const counts = { model: 'claude-writer', tokensIn: 1000, tokensCached: 0, tokensOut: 0 };
    expect(usageCost(tableOf(), { ...counts, tokensCacheWrite: 5000 })).toBeCloseTo(0.0025, 12);
    expect(usageCost(tableOf(), { ...counts, tokensCacheWrite: -5 })).toBeCloseTo(0.002, 12);
  });

  it('[PRC-18] tests the long-context threshold on the average prompt of the requests that the counts sum, and the rates apply to all counts (valid)', () => {
    const turn = {
      model: 'grok-4.7',
      tokensIn: 146_809,
      tokensCached: 3_201_408,
      tokensOut: 43_007,
    };
    expect(usageCost(tableOf(), { ...turn, requests: 40 })).toBeCloseTo(2.152364, 9);
    expect(usageCost(tableOf(), { ...turn, requests: 10 })).toBeCloseTo(4.304728, 9);
    expect(usageCost(tableOf(), { ...turn, requests: 2 })).toBeCloseTo(4.304728, 9);
    expect(usageCost(tableOf(), { ...turn, requests: 16 })).toBeCloseTo(4.304728, 9);
    expect(usageCost(tableOf(), { ...turn, requests: 17 })).toBeCloseTo(2.152364, 9);
  });

  it('[PRC-19] keeps the rule of one request when the count of requests is absent or 1 (valid)', () => {
    const turn = {
      model: 'grok-4.7',
      tokensIn: 146_809,
      tokensCached: 3_201_408,
      tokensOut: 43_007,
    };
    expect(usageCost(tableOf(), turn)).toBeCloseTo(4.304728, 9);
    expect(usageCost(tableOf(), { ...turn, requests: undefined })).toBeCloseTo(4.304728, 9);
    expect(usageCost(tableOf(), { ...turn, requests: 1 })).toBeCloseTo(4.304728, 9);
    expect(
      usageCost(tableOf(), {
        model: 'grok-4.7',
        tokensIn: 14_650,
        tokensCached: 10_112,
        tokensOut: 61,
        requests: 1,
      }),
    ).toBeCloseTo(0.034722, 9);
  });

  it('[PRC-20] treats a count of requests of 0, a negative one, NaN or infinity as absent (invalid, exceptional)', () => {
    const turn = {
      model: 'grok-4.7',
      tokensIn: 146_809,
      tokensCached: 3_201_408,
      tokensOut: 43_007,
    };
    const absent = [0, -3, 0.5, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (const requests of absent) {
      expect(usageCost(tableOf(), { ...turn, requests })).toBeCloseTo(4.304728, 9);
    }
  });
});
