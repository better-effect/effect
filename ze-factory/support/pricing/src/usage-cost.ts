import { priceOf } from './price-table.ts';
import type { PriceRates, PriceRow, PriceTable } from './price-table.ts';

export const TOKENS_PER_PRICE = 1_000_000;

export interface TokenCounts {
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensCacheWrite?: number | undefined;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly requests?: number | undefined;
}

const MIN_SUMMED_REQUESTS = 2;

function promptOf(counts: TokenCounts): number {
  const prompt = counts.tokensIn + counts.tokensCached;
  const { requests } = counts;
  if (requests === undefined || !Number.isFinite(requests) || requests < MIN_SUMMED_REQUESTS) {
    return prompt;
  }
  return prompt / requests;
}

function ratesFor(price: PriceRow, prompt: number): PriceRates {
  const long = price.longContext;
  return long !== undefined && prompt > long.above ? long : price;
}

export function usageCost(table: PriceTable, counts: TokenCounts): number | undefined {
  if (counts.tokensIn + counts.tokensCached + counts.tokensOut === 0) return 0;
  const price = priceOf(table, counts.model);
  if (price === undefined) return undefined;
  const rates = ratesFor(price, promptOf(counts));
  const written = Math.min(Math.max(counts.tokensCacheWrite ?? 0, 0), counts.tokensIn);
  return (
    ((counts.tokensIn - written) * rates.input +
      written * (rates.cacheWrite ?? rates.input) +
      counts.tokensCached * rates.cachedInput +
      counts.tokensOut * rates.output) /
    TOKENS_PER_PRICE
  );
}
