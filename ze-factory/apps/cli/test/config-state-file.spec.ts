import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const REPOSITORY_FILE = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');

function stateFileOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.stateFile : found.error.message;
}

describe('config key stateFile: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key leaves the field out and an empty section keeps the old write (CSTF-01), true and false are kept (CSTF-02), another value is refused by name (CSTF-03), and the file of the repository writes off the loop (CSTF-04)', () => {
  it('[CSTF-01] a missing key gives no field and an empty section gives the old write (valid)', () => {
    expect(stateFileOf({})).toBeUndefined();
    expect(stateFileOf({ stateFile: {} })).toStrictEqual({ offLoop: false });
  });

  it('[CSTF-02] true and false are kept (valid)', () => {
    for (const offLoop of [true, false]) {
      expect(stateFileOf({ stateFile: { offLoop } })).toStrictEqual({ offLoop });
    }
  });

  it('[CSTF-03] a section that is no object and a value that is no boolean are refused by name (invalid, exceptional)', () => {
    for (const stateFile of [3, null, []]) {
      expect(stateFileOf({ stateFile })).toBe('the config file has no valid stateFile');
    }
    for (const offLoop of [1, 'true', null]) {
      expect(stateFileOf({ stateFile: { offLoop } })).toBe(
        'the config file has no valid stateFile.offLoop',
      );
    }
  });

  it('[CSTF-04] the file of the repository sets it on (valid)', () => {
    const found = decodeConfig(readFileSync(REPOSITORY_FILE, 'utf8'));
    expect(found.kind === 'ok' && found.value.stateFile).toStrictEqual({ offLoop: true });
  });
});
