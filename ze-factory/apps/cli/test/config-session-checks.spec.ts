import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function checksOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.sessionChecks : found.error.message;
}

describe('config key sessionChecks: unit tests generated from this BDD description: Given the text of a config file with or without the key sessionChecks, When the start decodes the config, Then a missing key leaves the section out and an empty section keeps the door closed with the width 2 (CFSC-01), the values are kept (CFSC-02), and a wrong flag, a wrong width, a wrong command or a section that is no object is refused by name (CFSC-03, CFSC-04)', () => {
  it('[CFSC-01] a missing key gives no section, and an empty section is off with the width 2 (valid)', () => {
    expect(checksOf({})).toBeUndefined();
    expect(checksOf({ sessionChecks: {} })).toStrictEqual({
      enabled: false,
      width: 2,
      command: [],
    });
  });

  it('[CFSC-02] the values are kept (valid)', () => {
    const sessionChecks = { enabled: true, width: 3, command: ['node', '{mainClone}/x.ts'] };
    expect(checksOf({ sessionChecks })).toStrictEqual(sessionChecks);
  });

  it('[CFSC-03] a flag that is no boolean, a width below 1 or with a fraction and a command that is no list of words are refused by name (invalid)', () => {
    for (const enabled of ['true', 1, null]) {
      expect(checksOf({ sessionChecks: { enabled } })).toBe(
        'the config file has no valid sessionChecks.enabled',
      );
    }
    for (const width of [0, -1, 1.5, '2', null]) {
      expect(checksOf({ sessionChecks: { width } })).toBe(
        'the config file has no valid sessionChecks.width',
      );
    }
    for (const command of ['node', [1], null]) {
      expect(checksOf({ sessionChecks: { command } })).toBe(
        'the config file has no valid sessionChecks.command',
      );
    }
  });

  it('[CFSC-04] a section that is no object is refused by name (exceptional)', () => {
    for (const sessionChecks of [true, null, [], 'on']) {
      expect(checksOf({ sessionChecks })).toBe('the config file has no valid sessionChecks');
    }
  });
});
