import { ok } from '@better-effect/kernel';
import type { PriceSource } from '../../src/cli-types.ts';

const RATES = Object.freeze({ input: 1, cachedInput: 0.1, output: 5 });

export function pricesChecked(checked: string): PriceSource {
  return Object.freeze({
    file: '/prices.json',
    read: () =>
      ok({
        checked,
        models: {
          'claude-sonnet-5-5': RATES,
          'claude-opus-5-5': RATES,
          'gpt-6-luna': RATES,
          'grok-5': RATES,
        },
      }),
  });
}

export const TEST_PRICES: PriceSource = pricesChecked('2026-12-21');
