import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const GOOD = { loadPerCore: 1.5, minFreeMemoryPercent: 10 };

function decoded(heavyQueue: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
}

function configMessageOf(shortByCores: unknown): string | undefined {
  const found = decoded({ shortByCores });
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key heavyQueue.shortByCores: unit tests generated from this BDD description: Given the text of a config file with or without the key heavyQueue.shortByCores, When the start decodes the config, Then a missing key keeps the fixed short width, both bounds are kept, the optional ownJobLanes and widthEverySeconds are kept, a bound that is missing or out of its range is refused by name, and a value that is no object is refused (CFSC-01 to CFSC-06)', () => {
  it('[CFSC-01] a missing key leaves the section out, so the shortWidth stays fixed (valid)', () => {
    const found = decoded({});
    expect(found.kind === 'ok' && 'shortByCores' in found.value.heavyQueue).toBe(false);
  });

  it('[CFSC-02] both bounds are kept, also a free memory of 0 (valid)', () => {
    for (const shortByCores of [
      GOOD,
      { loadPerCore: 0.5, minFreeMemoryPercent: 0 },
      { ...GOOD, ownJobLanes: 1 },
      { ...GOOD, widthEverySeconds: 15 },
    ]) {
      const found = decoded({ shortByCores });
      expect(found.kind === 'ok' ? found.value.heavyQueue.shortByCores : 'refused').toStrictEqual(
        shortByCores,
      );
    }
  });

  it('[CFSC-03] a bound that is missing, out of range or no number is refused with its name (invalid)', () => {
    for (const loadPerCore of [0, -1, '1', undefined]) {
      expect(configMessageOf({ ...GOOD, loadPerCore })).toBe(
        'the config file has no valid heavyQueue.shortByCores.loadPerCore',
      );
    }
    for (const minFreeMemoryPercent of [-1, 100, '10', undefined]) {
      expect(configMessageOf({ ...GOOD, minFreeMemoryPercent })).toBe(
        'the config file has no valid heavyQueue.shortByCores.minFreeMemoryPercent',
      );
    }
  });

  it('[CFSC-05] an ownJobLanes that is no whole number from 1 up is refused with its name (invalid)', () => {
    for (const ownJobLanes of [0, -1, 1.5, '10', null]) {
      expect(configMessageOf({ ...GOOD, ownJobLanes })).toBe(
        'the config file has no valid heavyQueue.shortByCores.ownJobLanes',
      );
    }
  });

  it('[CFSC-06] a widthEverySeconds that is no whole number from 1 up is refused with its name (invalid)', () => {
    for (const widthEverySeconds of [0, -1, 1.5, '15', null]) {
      expect(configMessageOf({ ...GOOD, widthEverySeconds })).toBe(
        'the config file has no valid heavyQueue.shortByCores.widthEverySeconds',
      );
    }
  });

  it('[CFSC-04] a value that is no object is refused (exceptional)', () => {
    for (const value of [null, true, 5, []]) {
      expect(configMessageOf(value)).toBe('the config file has no valid heavyQueue.shortByCores');
    }
  });
});
