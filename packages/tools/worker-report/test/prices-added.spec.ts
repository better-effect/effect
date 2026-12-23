import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parsePrices, priceOf, usageCost } from '../src/index.ts';
import type { UsageEvent } from '@better-effect/tools-otel-report';
import type { PriceTable } from '../src/index.ts';

const PACKAGE_PRICES = path.resolve(import.meta.dirname, '../prices.json');
const NOW = Date.parse('2026-12-16T10:00:00Z');

function shipped(): PriceTable {
  const value: unknown = JSON.parse(readFileSync(PACKAGE_PRICES, 'utf8'));
  return parsePrices(value) ?? { models: {} };
}

function usage(
  model: string,
  tokensIn: number,
  tokensCached: number,
  tokensOut: number,
): UsageEvent {
  return {
    harness: 'codex',
    sessionID: 'x',
    time: NOW,
    model,
    tokensIn,
    tokensCached,
    tokensOut,
    cost: 0,
  };
}

describe('[worker-report-prices] the models that the first table left out', () => {
  it('[WRC-10] prices glm-5.3-flash at the Z.ai list price', () => {
    expect(priceOf(shipped(), 'glm-5.3-flash')).toStrictEqual({
      input: 0.15,
      cachedInput: 0.03,
      output: 0.5,
    });
    expect(usageCost(shipped(), usage('glm-5.3-flash', 1_000_000, 2_000_000, 100_000))).toBeCloseTo(
      0.26,
      9,
    );
  });

  it('[WRC-10] prices gpt-6.3-astra at the OpenAI list price with its long-context tier', () => {
    expect(priceOf(shipped(), 'gpt-6.3-astra')).toStrictEqual({
      input: 8,
      cachedInput: 0.4,
      output: 40,
      longContext: { above: 272_000, input: 16, cachedInput: 0.8, output: 60 },
    });
    expect(usageCost(shipped(), usage('gpt-6.3-astra', 100_000, 100_000, 10_000))).toBeCloseTo(
      1.24,
      9,
    );
    expect(usageCost(shipped(), usage('gpt-6.3-astra', 100_000, 200_000, 10_000))).toBeCloseTo(
      2.36,
      9,
    );
  });

  it('[WRC-10] [regression] gives no price to codex-auto-review, which OpenAI lists on no price page', () => {
    expect(priceOf(shipped(), 'codex-auto-review')).toBeUndefined();
    expect(usageCost(shipped(), usage('codex-auto-review', 1000, 0, 100))).toBeUndefined();
  });

  it('[WRC-10] names the official page of each added price in the table', () => {
    const text = readFileSync(PACKAGE_PRICES, 'utf8');
    expect(text).toContain('https://docs.z.ai/guides/overview/pricing');
    expect(text).toContain('https://developers.openai.com/api/docs/models/gpt-6.3-astra');
  });
});
