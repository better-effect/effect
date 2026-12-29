import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_WIP_PUSH } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function wipOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.wipPush : found.error.message;
}

describe('config key wipPush: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key leaves the field out and the code default is off (CWIP-01), a boolean is kept as written (CWIP-02), any other value is refused with the key named (CWIP-03), and the file of the repository turns the key on (CWIP-04)', () => {
  it('[CWIP-01] a config with no key has no field, and the default is off (valid)', () => {
    expect(wipOf({})).toBeUndefined();
    expect(DEFAULT_WIP_PUSH).toBe(false);
  });

  it('[CWIP-02] true and false are kept as written (valid)', () => {
    expect(wipOf({ wipPush: true })).toBe(true);
    expect(wipOf({ wipPush: false })).toBe(false);
  });

  it('[CWIP-03] a value that is no boolean is refused with wipPush named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(wipOf({ wipPush: value })).toBe('the config file has no valid wipPush');
    }
  });

  it('[CWIP-04] the repository config turns the key on (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.wipPush : undefined).toBe(true);
  });
});
