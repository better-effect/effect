import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CREATES_MIN, DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function budgetOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.ghBudget : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key ghBudget: unit tests generated from this BDD description: Given the text of a config file with or without the key ghBudget, When the start decodes the config, Then a missing key gives no ghBudget field so that the loop takes the code defaults, a full block is kept with no ceiling on a value and the time between saves of the ETag file is one of its keys, a part block gets the defaults for the keys it lacks, a budget of creates too small for one operation is refused with the reason, a value under its floor or no whole number and a block that is no object are named in one line, and the file of the repository sets the key', () => {
  it('[AD-CGB-01] a config with no ghBudget key gives no ghBudget field (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'ghBudget')),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? 'ghBudget' in found.value : undefined).toBe(false);
  });

  it('[AD-CGB-02] a full block is kept with no ceiling, and a part block gets the defaults (valid)', () => {
    const full = {
      cacheEntries: 90_000_000,
      reservePercent: 400,
      shareMs: 900_000_000,
      heldEveryMs: 7,
      etagSaveMs: 800_000_000,
      writeGapMs: 700_000_000,
      createsPerHour: 600_000_000,
      claimPercent: 300,
      firstPercent: 200,
      claimCreates: 3,
      batchMs: 900_000,
      beatGridMs: 1,
    };
    expect(budgetOf({ ghBudget: full })).toStrictEqual(full);
    expect(budgetOf({ ghBudget: { cacheEntries: 0 } })).toStrictEqual({
      ...DEFAULT_GH_BUDGET,
      cacheEntries: 0,
    });
    expect(budgetOf({ ghBudget: {} })).toStrictEqual(DEFAULT_GH_BUDGET);
  });

  it('[AD-CGB-03] each bad value names ghBudget and its key (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ cacheEntries: -1 }, 'ghBudget.cacheEntries'],
      [{ cacheEntries: 1.5 }, 'ghBudget.cacheEntries'],
      [{ cacheEntries: '10' }, 'ghBudget.cacheEntries'],
      [{ reservePercent: -1 }, 'ghBudget.reservePercent'],
      [{ reservePercent: 7.5 }, 'ghBudget.reservePercent'],
      [{ shareMs: -1 }, 'ghBudget.shareMs'],
      [{ shareMs: 0.5 }, 'ghBudget.shareMs'],
      [{ heldEveryMs: -60 }, 'ghBudget.heldEveryMs'],
      [{ heldEveryMs: 'often' }, 'ghBudget.heldEveryMs'],
      [{ etagSaveMs: -1 }, 'ghBudget.etagSaveMs'],
      [{ etagSaveMs: 2.5 }, 'ghBudget.etagSaveMs'],
      [{ writeGapMs: -1 }, 'ghBudget.writeGapMs'],
      [{ createsPerHour: 1.5 }, 'ghBudget.createsPerHour'],
      [{ createsPerHour: 'all' }, 'ghBudget.createsPerHour'],
      [{ claimPercent: -1 }, 'ghBudget.claimPercent'],
      [{ firstPercent: 0.5 }, 'ghBudget.firstPercent'],
      [{ claimCreates: -1 }, 'ghBudget.claimCreates'],
      [{ batchMs: -1 }, 'ghBudget.batchMs'],
      [{ beatGridMs: '30' }, 'ghBudget.beatGridMs'],
    ];
    for (const [block, name] of bad) {
      expect(messageOf({ ghBudget: block })).toBe(`the config file has no valid ${name}`);
    }
    expect(messageOf({ ghBudget: { cacheEntries: -1, reservePercent: -1 } })).toBe(
      'the config file has no valid ghBudget.cacheEntries, ghBudget.reservePercent',
    );
  });

  it('[AD-CGB-06] a budget of 1 create is refused with the reason, for a new issue with a parent needs 2, and 0 and 2 are kept (invalid, valid)', () => {
    expect(messageOf({ ghBudget: { createsPerHour: 1 } })).toBe(
      'the config file has no valid ghBudget.createsPerHour (use 0 for no limit, or at least 2: a new issue with a parent needs 2 creates)',
    );
    for (const createsPerHour of [0, CREATES_MIN]) {
      expect(budgetOf({ ghBudget: { createsPerHour } })).toMatchObject({ createsPerHour });
    }
  });

  it('[AD-CGB-04] a block that is no object names ghBudget (exceptional)', () => {
    for (const value of ['60', 5, null, [], true]) {
      expect(messageOf({ ghBudget: value })).toBe('the config file has no valid ghBudget');
    }
  });

  it('[AD-CGB-05] the config file of the repository sets the key (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.ghBudget : undefined).toStrictEqual({
      cacheEntries: 1000,
      reservePercent: 15,
      shareMs: 15_000,
      heldEveryMs: 60_000,
      etagSaveMs: 60_000,
      writeGapMs: 1000,
      createsPerHour: 400,
      claimPercent: 10,
      firstPercent: 4,
      claimCreates: 3,
      batchMs: 500,
      beatGridMs: 30_000,
    });
  });
});
