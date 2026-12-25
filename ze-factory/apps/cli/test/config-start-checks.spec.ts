import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_START_CHECKS } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function checksOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.startChecks : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key startChecks: unit tests generated from this BDD description: Given the text of a config file with or without the key startChecks, When the start decodes the config, Then a missing key gives no startChecks field so that the checks keep the code defaults of 60 s, 180 s, 90 s and one retry, a full block is kept with no ceiling on a value, a part block gets the defaults for the keys it lacks, a time under 1, a retries count under 0, a number that is no whole number and a block that is no object are named in one line, and the file of the repository sets the key', () => {
  it('[AD-CSC-01] a config with no startChecks key gives no startChecks field (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'startChecks')),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? 'startChecks' in found.value : undefined).toBe(false);
  });

  it('[AD-CSC-02] a full block is kept with no ceiling, and a part block gets the defaults (valid)', () => {
    const full = {
      limitSeconds: 90_000_000,
      fetchSeconds: 7,
      telemetrySeconds: 1,
      retries: 0,
      rateLimitMinutes: 0,
    };
    expect(checksOf({ startChecks: full })).toStrictEqual(full);
    expect(checksOf({ startChecks: { retries: 3 } })).toStrictEqual({
      ...DEFAULT_START_CHECKS,
      retries: 3,
    });
    expect(checksOf({ startChecks: {} })).toStrictEqual(DEFAULT_START_CHECKS);
  });

  it('[AD-CSC-03] each bad value names startChecks and its key, and all of them come in one line (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ limitSeconds: 0 }, 'startChecks.limitSeconds'],
      [{ fetchSeconds: -5 }, 'startChecks.fetchSeconds'],
      [{ telemetrySeconds: 1.5 }, 'startChecks.telemetrySeconds'],
      [{ retries: -1 }, 'startChecks.retries'],
      [{ retries: '1' }, 'startChecks.retries'],
      [{ rateLimitMinutes: -1 }, 'startChecks.rateLimitMinutes'],
    ];
    for (const [block, name] of bad) {
      expect(messageOf({ startChecks: block })).toBe(`the config file has no valid ${name}`);
    }
    expect(messageOf({ startChecks: { limitSeconds: 0, retries: -1 } })).toBe(
      'the config file has no valid startChecks.limitSeconds, startChecks.retries',
    );
  });

  it('[AD-CSC-04] a block that is no object names startChecks (exceptional)', () => {
    for (const value of ['60', 5, null, [], true]) {
      expect(messageOf({ startChecks: value })).toBe('the config file has no valid startChecks');
    }
  });

  it('[AD-CSC-05] the config file of the repository sets the key with the larger limits (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.startChecks : undefined).toStrictEqual({
      limitSeconds: 60,
      fetchSeconds: 180,
      telemetrySeconds: 90,
      retries: 1,
      rateLimitMinutes: 1440,
    });
  });
});
