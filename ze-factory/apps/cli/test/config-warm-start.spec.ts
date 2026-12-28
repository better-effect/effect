import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function warmOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.warmStart : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

const OFF = { enabled: false, harnesses: [] };

describe('config key warmStart: unit tests generated from this BDD description: Given the text of a config file with or without the key warmStart, When the start decodes the config, Then a missing key or a missing field gives the default that is off with no harness, the flag and the list of harness names are kept with no ceiling on the list, an empty list with the flag on is valid, a flag that is no boolean names warmStart.enabled, a list with a duplicate, a non-string or a bad name names warmStart.harnesses, a section that is no object names warmStart, both wrong fields are named in one line, and the file of the repository turns the warm start on for claude and grok and for review trees, and the flag reviewTrees is read the same way (CFWS-01 to CFWS-08)', () => {
  it('[CFWS-01] a config with no warmStart key, or an empty section, gives the default that is off (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'warmStart')),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? found.value.warmStart : undefined).toStrictEqual(OFF);
    expect(warmOf({ warmStart: {} })).toStrictEqual(OFF);
  });

  it('[CFWS-02] the flag and the list of harnesses are kept (valid)', () => {
    expect(warmOf({ warmStart: { enabled: true, harnesses: ['claude', 'grok'] } })).toStrictEqual({
      enabled: true,
      harnesses: ['claude', 'grok'],
    });
    expect(
      warmOf({ warmStart: { enabled: true, harnesses: ['claude', 'codex', 'opencode', 'grok'] } }),
    ).toStrictEqual({ enabled: true, harnesses: ['claude', 'codex', 'opencode', 'grok'] });
  });

  it('[CFWS-03] the flag on with an empty list decodes and turns nothing on (valid)', () => {
    expect(warmOf({ warmStart: { enabled: true, harnesses: [] } })).toStrictEqual({
      enabled: true,
      harnesses: [],
    });
  });

  it('[CFWS-04] a flag that is no boolean is refused with warmStart.enabled named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(messageOf({ warmStart: { enabled: value } })).toBe(
        'the config file has no valid warmStart.enabled',
      );
    }
  });

  it('[CFWS-05] a list with a duplicate, a non-string or a bad name is refused with warmStart.harnesses named (invalid)', () => {
    for (const value of [['claude', 'claude'], [1], ['Not A Name'], 'claude', null, {}]) {
      expect(messageOf({ warmStart: { harnesses: value } })).toBe(
        'the config file has no valid warmStart.harnesses',
      );
    }
  });

  it('[CFWS-06] a section that is no object is refused with warmStart named, and two wrong fields are named in one line (exceptional)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ warmStart: value })).toBe('the config file has no valid warmStart');
    }
    expect(messageOf({ warmStart: { enabled: 'x', harnesses: [1] } })).toBe(
      'the config file has no valid warmStart.enabled, warmStart.harnesses',
    );
  });

  it('[CFWS-07] the config file of the repository turns the warm start on for claude and grok (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.warmStart : undefined).toStrictEqual({
      enabled: true,
      harnesses: ['claude', 'grok'],
      reviewTrees: true,
    });
  });

  it('[CFWS-08] the flag reviewTrees is kept when it is on, leaves no field when it is off, and is refused by its name when it is no boolean (valid, invalid)', () => {
    const on = { enabled: true, harnesses: ['claude'], reviewTrees: true };
    expect(warmOf({ warmStart: on })).toStrictEqual(on);
    expect(warmOf({ warmStart: { ...on, reviewTrees: false } })).toStrictEqual({
      enabled: true,
      harnesses: ['claude'],
    });
    for (const value of ['yes', 1, null]) {
      expect(messageOf({ warmStart: { reviewTrees: value } })).toBe(
        'the config file has no valid warmStart.reviewTrees',
      );
    }
  });
});
