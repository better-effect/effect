import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function heavyOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.followWindowSeconds : 'refused';
}

function messageOf(heavyQueue: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key heavyQueue.followWindowSeconds: unit tests generated from this BDD description: Given the text of a config file with or without the key heavyQueue.followWindowSeconds, When the start decodes the config, Then a missing key and a 0 give no window, a whole number is kept with no ceiling, and a negative number, a fraction or a non-number is refused and named (CFFW-01 to CFFW-03)', () => {
  it('[CFFW-01] a missing key and a value of 0 give no window (valid)', () => {
    expect(heavyOf({})).toBeUndefined();
    expect(heavyOf({ followWindowSeconds: 0 })).toBeUndefined();
  });

  it('[CFFW-02] a whole number is kept, also a very large one (valid)', () => {
    expect(heavyOf({ followWindowSeconds: 20 })).toBe(20);
    expect(heavyOf({ followWindowSeconds: 1_000_000_000 })).toBe(1_000_000_000);
  });

  it('[CFFW-03] a negative number, a fraction and a value that is no number are refused with the key named (invalid, exceptional)', () => {
    for (const value of [-1, 1.5, '20', null, true]) {
      expect(messageOf({ followWindowSeconds: value })).toBe(
        'the config file has no valid heavyQueue.followWindowSeconds',
      );
    }
  });
});
