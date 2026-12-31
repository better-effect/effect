import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function ageOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.backgroundAgeSeconds : found.error.message;
}

describe('config key heavyQueue.backgroundAgeSeconds: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key keeps the old count (CBGA-01), a whole number from 1 up is kept (CBGA-02), another value is refused by name (CBGA-03), and the file of the repository sets 600 (CBGA-04)', () => {
  it('[CBGA-01] a missing key gives no field (valid)', () => {
    expect(ageOf({})).toBeUndefined();
  });

  it('[CBGA-02] a whole number is kept (valid)', () => {
    expect(ageOf({ backgroundAgeSeconds: 60 })).toBe(60);
  });

  it('[CBGA-03] a value that is no whole number from 1 up is refused with its name (invalid, exceptional)', () => {
    for (const backgroundAgeSeconds of [0, -1, 1.5, '60', null]) {
      expect(ageOf({ backgroundAgeSeconds })).toBe(
        'the config file has no valid heavyQueue.backgroundAgeSeconds',
      );
    }
  });

  it('[CBGA-04] the file of the repository sets 600 (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' && found.value.heavyQueue.backgroundAgeSeconds).toBe(600);
  });
});
