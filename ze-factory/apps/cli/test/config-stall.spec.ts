import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function stallOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.stall : found.error.message;
}

describe('config key stall: unit tests generated from this BDD description: Given the text of a config file with or without the key stall, When the start decodes the config, Then a missing key has no field, an empty section gives 10 minutes, a whole number from 0 is kept and 0 turns the detector off, a wrong value is refused and named, and the file of the repository sets 10', () => {
  it('[CSTL-01] a missing key has no field, an empty section gives 10 and a whole number from 0 is kept (valid)', () => {
    expect(stallOf({})).toBeUndefined();
    expect(stallOf({ stall: {} })).toStrictEqual({ afterMinutes: 10 });
    for (const afterMinutes of [0, 1, 45]) {
      expect(stallOf({ stall: { afterMinutes } })).toStrictEqual({ afterMinutes });
    }
  });

  it('[CSTL-02] a section that is no object and a value that is no whole number from 0 are refused by name (invalid)', () => {
    for (const stall of [3, 'on', null, []]) {
      expect(stallOf({ stall })).toBe('the config file has no valid stall');
    }
    for (const afterMinutes of [-1, 1.5, '3', null]) {
      expect(stallOf({ stall: { afterMinutes } })).toBe(
        'the config file has no valid stall.afterMinutes',
      );
    }
  });

  it('[CSTL-03] the repository config sets 10 minutes (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.stall : undefined).toStrictEqual({ afterMinutes: 10 });
  });
});
