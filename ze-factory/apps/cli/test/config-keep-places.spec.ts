import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function keepOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.keepPlacesMinutes : found.error.message;
}

describe('config key heavyQueue.keepPlacesMinutes: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key keeps no place (CKPL-01), a whole number from 1 up is kept (CKPL-02), another value is refused by name (CKPL-03), and the file of the repository sets 30 (CKPL-04)', () => {
  it('[CKPL-01] a missing key gives no field (valid)', () => {
    expect(keepOf({})).toBeUndefined();
  });

  it('[CKPL-02] a whole number is kept (valid)', () => {
    expect(keepOf({ keepPlacesMinutes: 5 })).toBe(5);
  });

  it('[CKPL-03] a value that is no whole number from 1 up is refused with its name (invalid, exceptional)', () => {
    for (const keepPlacesMinutes of [0, -1, 1.5, '30', null]) {
      expect(keepOf({ keepPlacesMinutes })).toBe(
        'the config file has no valid heavyQueue.keepPlacesMinutes',
      );
    }
  });

  it('[CKPL-04] the file of the repository sets 30 (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' && found.value.heavyQueue.keepPlacesMinutes).toBe(30);
  });
});
