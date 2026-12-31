import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_START } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function foundOf(start: unknown) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), start }));
}

function startOf(start: unknown): unknown {
  const found = foundOf(start);
  return found.kind === 'ok' ? found.value.start : undefined;
}

describe('config key start: unit tests generated from this BDD description: Given the text of a config file with or without the key start, When the start decodes the config, Then a missing key gives no field and the code default keeps the old start (CFST-01), a part block gets the defaults for the keys it lacks (CFST-02), a bad value names its key (CFST-03), a block that is no object names start (CFST-04), and the file of the repository turns the claim first, the claim of a ready slot, the saved login and the renewal of the supervisor on (CFST-05)', () => {
  it('[CFST-01] a config with no start key gives no field, and the default is the old start (valid)', () => {
    const found = decodeConfig(JSON.stringify(sampleConfig()));
    expect(found.kind === 'ok' ? 'start' in found.value : undefined).toBe(false);
    expect(DEFAULT_START).toStrictEqual({
      claimFirst: false,
      claimOnReady: false,
      boardMaxAgeMinutes: 15,
      savedLogin: false,
      renewSupervisor: false,
      healthyMinutes: 30,
    });
  });

  it('[CFST-02] a part block gets its defaults (valid)', () => {
    expect(startOf({ claimFirst: true })).toStrictEqual({ ...DEFAULT_START, claimFirst: true });
    expect(startOf({})).toStrictEqual(DEFAULT_START);
  });

  it('[CFST-03] each bad value names its key, and all of them come in one line (invalid)', () => {
    const found = foundOf({
      claimFirst: 1,
      claimOnReady: 'on',
      boardMaxAgeMinutes: 0,
      savedLogin: 'yes',
      renewSupervisor: 0,
      healthyMinutes: 0,
    });
    expect(found.kind === 'failure' ? found.error.message : '').toBe(
      'the config file has no valid start.claimFirst, start.claimOnReady, start.boardMaxAgeMinutes, start.savedLogin, start.renewSupervisor, start.healthyMinutes',
    );
  });

  it('[CFST-04] a block that is no object names start (exceptional)', () => {
    for (const value of [5, null, [], 'x']) {
      const found = foundOf(value);
      expect(found.kind === 'failure' ? found.error.message : '').toBe(
        'the config file has no valid start',
      );
    }
  });

  it('[CFST-05] the config file of the repository turns them on (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.start : undefined).toStrictEqual({
      claimFirst: true,
      claimOnReady: true,
      boardMaxAgeMinutes: 15,
      savedLogin: true,
      renewSupervisor: true,
      healthyMinutes: 10,
    });
  });
});
