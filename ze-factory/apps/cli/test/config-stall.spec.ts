import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function stallOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.stall : found.error.message;
}

describe('config key stall: unit tests generated from this BDD description: Given the text of a config file with or without the key stall, When the start decodes the config, Then a missing key has no field, an empty section gives 10 minutes and 0 runs, a whole number from 0 is kept, a wrong value is refused and named, and the file of the repository sets 10 minutes, 2 runs and a list of 20 issues that wait for the owner', () => {
  it('[CSTL-01] a missing key has no field, an empty section gives 10 and 0, and a whole number from 0 is kept (valid)', () => {
    expect(stallOf({})).toBeUndefined();
    expect(stallOf({ stall: {} })).toStrictEqual({ afterMinutes: 10, maxRuns: 0 });
    for (const afterMinutes of [0, 1, 45]) {
      expect(stallOf({ stall: { afterMinutes } })).toStrictEqual({ afterMinutes, maxRuns: 0 });
      const maxRuns = afterMinutes;
      expect(stallOf({ stall: { maxRuns } })).toStrictEqual({ afterMinutes: 10, maxRuns });
    }
  });

  it('[CSTL-02] a section that is no object and a value that is no whole number from 0 are refused by name (invalid)', () => {
    for (const stall of [3, 'on', null, []]) {
      expect(stallOf({ stall })).toBe('the config file has no valid stall');
    }
    for (const key of ['afterMinutes', 'maxRuns']) {
      for (const value of [-1, 1.5, '3', null]) {
        expect(stallOf({ stall: { [key]: value } })).toBe(
          `the config file has no valid stall.${key}`,
        );
      }
    }
  });

  it('[CSTL-03] the repository config sets 10 minutes, 2 runs and 20 rows (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.stall : undefined).toStrictEqual({
      afterMinutes: 10,
      maxRuns: 2,
      ownerWaits: 20,
    });
  });

  it('[CSTL-04] ownerWaits is kept from 1, 0 leaves it out, and any other value is refused by name (valid, invalid)', () => {
    const usual = { afterMinutes: 10, maxRuns: 0 };
    expect(stallOf({ stall: { ownerWaits: 3 } })).toStrictEqual({ ...usual, ownerWaits: 3 });
    expect(stallOf({ stall: { ownerWaits: 0 } })).toStrictEqual(usual);
    for (const value of [-1, 1.5, '3', null]) {
      expect(stallOf({ stall: { ownerWaits: value } })).toBe(
        'the config file has no valid stall.ownerWaits',
      );
    }
  });
});
