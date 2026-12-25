import { amount } from '@better-effect/zf-harness-contract/otel';
import type { LogRecord } from '@better-effect/zf-harness-contract/otel';

export interface RequestCounts {
  readonly tokensIn: number;
  readonly tokensCacheWrite: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export function requestCounts(attributes: LogRecord['attributes']): RequestCounts {
  const written = amount(attributes, 'cache_creation_tokens');
  return {
    tokensIn: amount(attributes, 'input_tokens') + written,
    tokensCacheWrite: written,
    tokensCached: amount(attributes, 'cache_read_tokens'),
    tokensOut: amount(attributes, 'output_tokens'),
    cost: amount(attributes, 'cost_usd'),
  };
}
