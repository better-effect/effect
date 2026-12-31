import type { UnpricedUse, Usage, UsageGap } from './documents.ts';

export interface TokenKinds {
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
}

const COST_DIGITS = 4;
const NO_UNPRICED: readonly UnpricedUse[] = Object.freeze([]);

export function reportedUsage(
  counts: TokenKinds,
  cost: number | 'unpriced',
  price: string,
  unpriced: readonly UnpricedUse[] = NO_UNPRICED,
): Usage {
  return {
    tokens: counts.tokensIn + counts.tokensCached + counts.tokensOut,
    tokensIn: counts.tokensIn,
    tokensCached: counts.tokensCached,
    tokensOut: counts.tokensOut,
    cost,
    price,
    usage: 'reported',
    unpriced,
  };
}

export function noSessionUsage(price: string): Usage {
  return {
    tokens: 0,
    tokensIn: 0,
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
    price,
    usage: 'no-session',
    unpriced: NO_UNPRICED,
  };
}

export function gapUsage(gap: Exclude<UsageGap, 'no-session'>, price: string): Usage {
  return {
    tokens: 'unknown',
    tokensIn: 'unknown',
    tokensCached: 'unknown',
    tokensOut: 'unknown',
    cost: 'unknown',
    price,
    usage: gap,
    unpriced: NO_UNPRICED,
  };
}

export function costText(cost: Usage['cost']): string {
  if (typeof cost === 'string') return cost;
  return Number.isFinite(cost) && cost >= 0 ? cost.toFixed(COST_DIGITS) : 'unknown';
}
