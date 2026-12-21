import { ok } from '@better-effect/kernel';
import type { PriceSource } from '../../src/cli.ts';

const RATES = Object.freeze({ input: 1, cachedInput: 0.1, output: 5 });

export const TEST_PRICES: PriceSource = Object.freeze({
  file: '/prices.json',
  read: () =>
    ok({
      checked: '2026-12-21',
      models: {
        'claude-sonnet-5-5': RATES,
        'claude-opus-5-5': RATES,
        'gpt-6-luna': RATES,
        'grok-5': RATES,
      },
    }),
});
