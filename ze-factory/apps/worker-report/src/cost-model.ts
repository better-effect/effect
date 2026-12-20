import type { UsageEvent } from '@better-effect/tools-otel-report';

export interface PriceRates {
  readonly input: number;
  readonly cachedInput: number;
  readonly output: number;
}

export interface LongContextRates extends PriceRates {
  readonly above: number;
}

export interface PriceRow extends PriceRates {
  readonly longContext?: LongContextRates | undefined;
}

export interface PriceTable {
  readonly models: Readonly<Record<string, PriceRow>>;
}

export interface ClaimMarker {
  readonly issue: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly line: string;
}

export interface ClaimWindow {
  readonly issue: number;
  readonly stage: string;
  readonly worker: string;
  readonly from: number;
  readonly to: number;
}

export type CostRowKind = 'issue' | 'team' | 'not-linked';

export interface CostRow {
  readonly kind: CostRowKind;
  readonly label: string;
  readonly issue: number | undefined;
  readonly pullRequest: number | undefined;
  readonly sessions: number;
  readonly harnesses: Readonly<Record<string, number>>;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
  readonly noPrice: readonly string[];
}

export interface CostTotal {
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
  readonly noPrice: readonly string[];
}

export interface CostView {
  readonly rows: readonly CostRow[];
  readonly total: CostTotal;
  readonly noTokens: readonly string[];
}

export interface CostInput {
  readonly harnesses: readonly string[];
  readonly usage: readonly UsageEvent[];
  readonly slots: ReadonlyMap<string, string>;
  readonly windows: readonly ClaimWindow[];
  readonly pulls: ReadonlyMap<number, number>;
  readonly prices: PriceTable;
}
