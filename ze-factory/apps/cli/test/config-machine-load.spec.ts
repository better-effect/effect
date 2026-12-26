import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function loadOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  return found.kind === 'ok' ? found.value.heavyQueue.machineLoadPerCore : found.error.message;
}

describe('config key heavyQueue.machineLoadPerCore: unit tests generated from this BDD description: Given the text of a config file with or without the key heavyQueue.machineLoadPerCore, When the start decodes the config, Then a missing key gives no field so that the bound of the code stays (CFML-01), a number of 0 or more is kept (CFML-02), another value is refused by name (CFML-03), and the file of the repository has no bound, because heavyQueue.cpuTarget reads the CPU use (CFML-04)', () => {
  it('[CFML-01] a missing key gives no field (valid)', () => {
    expect(loadOf({})).toBeUndefined();
  });

  it('[CFML-02] a fraction and a 0 are kept (valid)', () => {
    expect(loadOf({ machineLoadPerCore: 1.75 })).toBe(1.75);
    expect(loadOf({ machineLoadPerCore: 0 })).toBe(0);
  });

  it('[CFML-03] a negative number and a value that is no number are refused with the key named (invalid, exceptional)', () => {
    for (const value of [-1, '2', null, true]) {
      expect(loadOf({ machineLoadPerCore: value })).toBe(
        'the config file has no valid heavyQueue.machineLoadPerCore',
      );
    }
  });

  it('[CFML-04] the config file of the repository turns the bound off (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.heavyQueue.machineLoadPerCore : undefined).toBe(0);
  });
});
