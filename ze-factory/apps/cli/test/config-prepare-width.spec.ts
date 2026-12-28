import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function heavyOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.prepareWidth : 'refused';
}

function messageOf(heavyQueue: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key heavyQueue.prepareWidth: unit tests generated from this BDD description: Given the text of a config file with or without the key heavyQueue.prepareWidth, When the start decodes the config, Then a missing key and a 0 give no lanes of their own to the prepare jobs, a whole number is kept with no ceiling, and a negative number, a fraction or a non-number is refused and named (CFPW-01 to CFPW-03)', () => {
  it('[CFPW-01] a missing key and a value of 0 give no lanes of their own to the prepare jobs (valid)', () => {
    expect(heavyOf({})).toBeUndefined();
    expect(heavyOf({ prepareWidth: 0 })).toBeUndefined();
  });

  it('[CFPW-02] a whole number is kept, also a very large one (valid)', () => {
    expect(heavyOf({ prepareWidth: 3 })).toBe(3);
    expect(heavyOf({ prepareWidth: 1_000_000_000 })).toBe(1_000_000_000);
  });

  it('[CFPW-03] a negative number, a fraction and a value that is no number are refused with the key named (invalid, exceptional)', () => {
    for (const value of [-1, 1.5, '20', null, true]) {
      expect(messageOf({ prepareWidth: value })).toBe(
        'the config file has no valid heavyQueue.prepareWidth',
      );
    }
  });
});
