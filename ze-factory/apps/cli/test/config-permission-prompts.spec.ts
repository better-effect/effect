import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { PERMISSION_GRACE_MAX_SECONDS } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function graceOf(patch: Record<string, unknown>): number | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.permissionPrompts.graceSeconds : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

const PROBLEM = 'the config file has no valid permissionPrompts.graceSeconds';

describe('config key permissionPrompts: unit tests generated from this BDD description: Given the text of a config file with or without the key permissionPrompts, When the start decodes the config, Then a missing key or a missing graceSeconds gives 0, a whole number from 0 to 3600 is kept, a value that is no whole number in that range names permissionPrompts.graceSeconds, a section that is no object names permissionPrompts, and the file of the repository gives 0 (AD-CPP-01 to AD-CPP-06)', () => {
  it('[AD-CPP-01] a config with no permissionPrompts key gives a grace of 0 (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(
        Object.entries(sampleConfig()).filter(([key]) => key !== 'permissionPrompts'),
      ),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? found.value.permissionPrompts : undefined).toStrictEqual({
      graceSeconds: 0,
    });
    expect(graceOf({ permissionPrompts: {} })).toBe(0);
  });

  it('[AD-CPP-02] a whole number from 0 up to the bound is kept (valid)', () => {
    expect(graceOf({ permissionPrompts: { graceSeconds: 0 } })).toBe(0);
    expect(graceOf({ permissionPrompts: { graceSeconds: 45 } })).toBe(45);
    expect(graceOf({ permissionPrompts: { graceSeconds: PERMISSION_GRACE_MAX_SECONDS } })).toBe(
      3600,
    );
  });

  it('[AD-CPP-03] a negative number, a fraction and a number above the bound are refused with the key named (invalid)', () => {
    for (const value of [-1, 1.5, PERMISSION_GRACE_MAX_SECONDS + 1, 1e9]) {
      expect(messageOf({ permissionPrompts: { graceSeconds: value } })).toBe(PROBLEM);
    }
  });

  it('[AD-CPP-04] a value that is no number is refused with the key named (invalid)', () => {
    for (const value of ['30', true, null, [], {}]) {
      expect(messageOf({ permissionPrompts: { graceSeconds: value } })).toBe(PROBLEM);
    }
  });

  it('[AD-CPP-05] a section that is no object is refused with permissionPrompts named (exceptional)', () => {
    for (const value of [5, 'yes', null, [], true]) {
      expect(messageOf({ permissionPrompts: value })).toBe(
        'the config file has no valid permissionPrompts',
      );
    }
  });

  it('[AD-CPP-06] the config file of the repository gives a grace of 0 (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.permissionPrompts : undefined).toStrictEqual({
      graceSeconds: 0,
    });
  });
});
