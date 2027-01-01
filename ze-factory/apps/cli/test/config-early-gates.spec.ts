import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_EARLY_GATES } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function earlyOf(text: string): unknown {
  const found = decodeConfig(text);
  return found.kind === 'ok' ? found.value.earlyGates : 'refused';
}

function withSection(patch: Record<string, unknown>): string {
  return JSON.stringify({ ...sampleConfig(), ...patch });
}

function configMessageOf(section: unknown): string | undefined {
  const found = decodeConfig(withSection({ earlyGates: section }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key earlyGates: unit tests generated from this BDD description: Given the text of a config file with or without the key earlyGates, When the start decodes the config, Then a missing key leaves the field out and an empty section starts no gate early (CREG-01), the written value is kept (CREG-02), a bad value is refused with its name (CREG-03), and the file of the repository holds the key and one word changes it (CREG-04)', () => {
  it('[CREG-01] a missing key has no field, and an empty section is the default, which is off (valid)', () => {
    expect(earlyOf(withSection({}))).toBeUndefined();
    expect(earlyOf(withSection({ earlyGates: {} }))).toStrictEqual(DEFAULT_EARLY_GATES);
    expect(DEFAULT_EARLY_GATES.enabled).toBe(false);
  });

  it('[CREG-02] true and false are kept (valid)', () => {
    for (const enabled of [true, false]) {
      expect(earlyOf(withSection({ earlyGates: { enabled } }))).toStrictEqual({ enabled });
    }
  });

  it('[CREG-03] a section that is no object and a value that is no boolean are refused with the name of the key (invalid, exceptional)', () => {
    expect(configMessageOf(true)).toBe('the config file has no valid earlyGates');
    expect(configMessageOf(null)).toBe('the config file has no valid earlyGates');
    for (const enabled of ['true', 1, {}, null]) {
      expect(configMessageOf({ enabled })).toBe('the config file has no valid earlyGates.enabled');
    }
  });

  it('[CREG-04] the repository config has the key with the value false, and the value true is a valid file (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const text = readFileSync(file, 'utf8');
    expect(earlyOf(text)).toStrictEqual({ enabled: false });
    const on = text.replace(
      '"earlyGates": { "enabled": false }',
      '"earlyGates": { "enabled": true }',
    );
    expect(earlyOf(on)).toStrictEqual({ enabled: true });
  });
});
