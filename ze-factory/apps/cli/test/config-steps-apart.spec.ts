import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function apartOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.prepareStepsApart : found.error.message;
}

describe('config key heavyQueue.prepareStepsApart: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key gives no field, true and false are kept, a value that is no boolean names the key, and the file of the repository turns it on (CFSA-01 to CFSA-03)', () => {
  it('[CFSA-01] a missing key gives no field, and a boolean is kept (valid)', () => {
    expect(apartOf({})).toBeUndefined();
    expect(apartOf({ prepareStepsApart: true })).toBe(true);
    expect(apartOf({ prepareStepsApart: false })).toBe(false);
  });

  it('[CFSA-02] a value that is no boolean names the key (invalid, exceptional)', () => {
    for (const prepareStepsApart of ['yes', 1, null, {}]) {
      expect(apartOf({ prepareStepsApart })).toBe(
        'the config file has no valid heavyQueue.prepareStepsApart',
      );
    }
  });

  it('[CFSA-03] the config file of the repository turns it on (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' && found.value.heavyQueue.prepareStepsApart).toBe(true);
  });
});
