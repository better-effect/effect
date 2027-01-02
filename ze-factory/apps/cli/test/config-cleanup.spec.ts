import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function decoded(patch: Record<string, unknown>): ReturnType<typeof decodeConfig> {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

function cleanupOf(patch: Record<string, unknown>): unknown {
  const found = decoded(patch);
  return found.kind === 'ok' ? found.value.cleanup : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decoded(patch);
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key cleanup: unit tests generated from this BDD description: Given the text of a config file with or without the key cleanup, When the start decodes the config, Then a missing key leaves the field out, an empty section turns removeMerged on and a written value is kept (CCLN-01), a section that is no object names cleanup and a value that is no boolean names cleanup.removeMerged (CCLN-02), and the file of the repository turns it on (CCLN-03)', () => {
  it('[CCLN-01] no key leaves the field out, an empty section gives the default, and true and false are kept (valid)', () => {
    expect(cleanupOf({})).toBeUndefined();
    expect(cleanupOf({ cleanup: {} })).toStrictEqual({ removeMerged: true });
    for (const removeMerged of [true, false]) {
      expect(cleanupOf({ cleanup: { removeMerged } })).toStrictEqual({ removeMerged });
    }
  });

  it('[CCLN-02] a wrong section and a wrong value are refused with their names (invalid)', () => {
    for (const cleanup of [3, 'on', null, [], true]) {
      expect(messageOf({ cleanup })).toBe('the config file has no valid cleanup');
    }
    for (const removeMerged of [1, 'true', null, []]) {
      expect(messageOf({ cleanup: { removeMerged } })).toBe(
        'the config file has no valid cleanup.removeMerged',
      );
    }
  });

  it('[CCLN-03] the repository config turns it on (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.cleanup : undefined).toStrictEqual({
      removeMerged: true,
      passSeconds: 120,
    });
  });

  it('[CCLN-04] passSeconds is kept as a whole number, 0 is the old pass with no bound, and another value is refused by name (valid, invalid)', () => {
    expect(cleanupOf({ cleanup: { passSeconds: 30 } })).toStrictEqual({
      removeMerged: true,
      passSeconds: 30,
    });
    expect(cleanupOf({ cleanup: { passSeconds: 0 } })).toStrictEqual({ removeMerged: true });
    for (const passSeconds of [-1, 1.5, '30', null]) {
      expect(messageOf({ cleanup: { passSeconds } })).toBe(
        'the config file has no valid cleanup.passSeconds',
      );
    }
  });
});
