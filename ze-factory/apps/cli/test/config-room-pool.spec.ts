import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_ROOM_POOL } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function foundOf(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

function poolOf(patch: Record<string, unknown>): unknown {
  const found = foundOf(patch);
  return found.kind === 'ok' ? found.value.roomPool : undefined;
}

function configMessageOf(roomPool: unknown): string | undefined {
  const found = foundOf({ roomPool });
  return found.kind === 'failure' ? found.error.message : undefined;
}

const FULL = { size: 3, everySeconds: 60, maxAgeMinutes: 30, minFreeGb: 5 };

describe('config key roomPool: unit tests generated from this BDD description: Given the text of a config file with or without the key roomPool, When the start decodes the config, Then a missing key gives no pool, a full block is kept, a part block gets the defaults for the keys it lacks, a size of 0 is kept so that the pool empties itself, the word auto is kept, a number below its lower bound or no whole number names roomPool and the key, all problems come in one line, a block that is no object names roomPool, the file of the repository turns the pool on (CFRP-01 to CFRP-05), and the keys that widen the pool are left out when they are missing, kept as written and refused by name (CFRP-06), and the switches mendFirst, clone and cloneOnAsk are kept as booleans only (CFRP-07)', () => {
  it('[CFRP-01] a config with no roomPool key gives no roomPool field, and the code default is off (valid)', () => {
    const found = foundOf({});
    expect(found.kind === 'ok' ? 'roomPool' in found.value : undefined).toBe(false);
    expect(DEFAULT_ROOM_POOL.size).toBe(0);
  });

  it('[CFRP-02] a full block is kept, a part block gets its defaults and a size of 0 stays (valid)', () => {
    expect(poolOf({ roomPool: FULL })).toStrictEqual(FULL);
    expect(poolOf({ roomPool: { size: 4 } })).toStrictEqual({ ...DEFAULT_ROOM_POOL, size: 4 });
    expect(poolOf({ roomPool: { size: 'auto' } })).toStrictEqual({
      ...DEFAULT_ROOM_POOL,
      size: 'auto',
    });
    expect(poolOf({ roomPool: { size: 0 } })).toStrictEqual(DEFAULT_ROOM_POOL);
  });

  it('[CFRP-03] each bad value names roomPool and its key, and all of them come in one line (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ size: -1 }, 'roomPool.size'],
      [{ size: 1.5 }, 'roomPool.size'],
      [{ size: '2' }, 'roomPool.size'],
      [{ size: null }, 'roomPool.size'],
      [{ everySeconds: 4 }, 'roomPool.everySeconds'],
      [{ maxAgeMinutes: 9 }, 'roomPool.maxAgeMinutes'],
      [{ minFreeGb: 0 }, 'roomPool.minFreeGb'],
      [{ parallel: 0 }, 'roomPool.parallel'],
      [{ maxSize: 1.5 }, 'roomPool.maxSize'],
      [{ loadPerCore: '2' }, 'roomPool.loadPerCore'],
      [{ minFreeMemoryPercent: 101 }, 'roomPool.minFreeMemoryPercent'],
      [{ size: -1, minFreeGb: 0 }, 'roomPool.size, roomPool.minFreeGb'],
    ];
    for (const [block, names] of bad) {
      expect(configMessageOf(block)).toBe(`the config file has no valid ${names}`);
    }
  });

  it('[CFRP-04] a block that is no object names roomPool (exceptional)', () => {
    for (const value of [5, 'yes', null, [], true]) {
      expect(configMessageOf(value)).toBe('the config file has no valid roomPool');
    }
  });

  it('[CFRP-05] the config file of the repository turns the pool on with a size that follows the team and gives the prepare jobs their own lanes (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.roomPool : undefined).toStrictEqual({
      size: 'auto',
      everySeconds: 20,
      maxAgeMinutes: 1440,
      minFreeGb: 40,
      parallel: 4,
      maxSize: 24,
      loadPerCore: 2,
      minFreeMemoryPercent: 10,
      mendFirst: true,
      clone: true,
      cloneOnAsk: true,
    });
    expect(found.kind === 'ok' ? found.value.heavyQueue.prepareWidth : undefined).toBe(5);
  });

  it('[CFRP-06] the keys that widen the pool are kept as written (valid)', () => {
    const wide = { ...FULL, parallel: 2, maxSize: 9, loadPerCore: 1.5, minFreeMemoryPercent: 5 };
    expect(poolOf({ roomPool: wide })).toStrictEqual(wide);
  });

  it('[CFRP-07] the switches mendFirst and clone are kept as written, are left out when they are missing, and a value that is no boolean names its key (valid, invalid, exceptional)', () => {
    for (const on of [true, false]) {
      const switched = { ...FULL, mendFirst: on, clone: on, cloneOnAsk: on };
      expect(poolOf({ roomPool: switched })).toStrictEqual(switched);
    }
    expect(poolOf({ roomPool: FULL })).not.toHaveProperty('clone');
    expect(poolOf({ roomPool: FULL })).not.toHaveProperty('cloneOnAsk');
    expect(configMessageOf({ mendFirst: 'yes', clone: null, cloneOnAsk: 1 })).toBe(
      'the config file has no valid roomPool.mendFirst, roomPool.clone, roomPool.cloneOnAsk',
    );
  });
});
