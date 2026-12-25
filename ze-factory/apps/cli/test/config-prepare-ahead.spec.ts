import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PREPARE_AHEAD } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function aheadOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.prepareAhead : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

const FULL = { count: 3, states: ['green'], everySeconds: 60, maxAgeMinutes: 30, minFreeGb: 5 };

describe('config key prepareAhead: unit tests generated from this BDD description: Given the text of a config file with or without the key prepareAhead, When the start decodes the config, Then a missing key gives no prepareAhead field so that the director keeps the code default of count 0, a full block is kept, a part block gets the defaults for the keys it lacks, no key has an upper bound, a count below 0, a number that is no whole number, a time or a disk size below its lower bound, and a states list that is empty, holds another state or repeats one each name prepareAhead and the key, all problems come in one line, a block that is no object names prepareAhead, and the file of the repository turns it off with a count of 0, because the room pool prepares the worktrees', () => {
  it('[AD-CAH-01] a config with no prepareAhead key gives no prepareAhead field, and the code default is off (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'prepareAhead')),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? 'prepareAhead' in found.value : undefined).toBe(false);
    expect(DEFAULT_PREPARE_AHEAD.count).toBe(0);
  });

  it('[AD-CAH-02] a full block is kept and a part block gets its defaults (valid)', () => {
    expect(aheadOf({ prepareAhead: FULL })).toStrictEqual(FULL);
    expect(aheadOf({ prepareAhead: { count: 2 } })).toStrictEqual({
      ...DEFAULT_PREPARE_AHEAD,
      count: 2,
    });
    expect(aheadOf({ prepareAhead: {} })).toStrictEqual(DEFAULT_PREPARE_AHEAD);
    expect(aheadOf({ prepareAhead: { count: 0 } })).toStrictEqual(DEFAULT_PREPARE_AHEAD);
    expect(aheadOf({ prepareAhead: { count: 500, everySeconds: 90_000 } })).toMatchObject({
      count: 500,
      everySeconds: 90_000,
    });
    expect(aheadOf({ prepareAhead: { states: ['green', 'red'] } })).toMatchObject({
      states: ['red', 'green'],
    });
  });

  it('[AD-CAH-03] each bad value names prepareAhead and its key, and all of them come in one line (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ count: -1 }, 'prepareAhead.count'],
      [{ count: 1.5 }, 'prepareAhead.count'],
      [{ count: '2' }, 'prepareAhead.count'],
      [{ everySeconds: 0 }, 'prepareAhead.everySeconds'],
      [{ maxAgeMinutes: 9 }, 'prepareAhead.maxAgeMinutes'],
      [{ minFreeGb: 0 }, 'prepareAhead.minFreeGb'],
      [{ states: [] }, 'prepareAhead.states'],
      [{ states: ['plan'] }, 'prepareAhead.states'],
      [{ states: ['red', 'red'] }, 'prepareAhead.states'],
      [{ states: 'red' }, 'prepareAhead.states'],
    ];
    for (const [block, name] of bad) {
      expect(messageOf({ prepareAhead: block })).toBe(`the config file has no valid ${name}`);
    }
    expect(messageOf({ prepareAhead: { count: -2, everySeconds: 1, states: [] } })).toBe(
      'the config file has no valid prepareAhead.states, prepareAhead.count, prepareAhead.everySeconds',
    );
  });

  it('[AD-CAH-04] a block that is no object names prepareAhead (exceptional)', () => {
    for (const value of [5, 'yes', null, [], true]) {
      expect(messageOf({ prepareAhead: value })).toBe('the config file has no valid prepareAhead');
    }
  });

  it('[AD-CAH-05] the config file of the repository turns it off with a count of 0 and keeps the other keys (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.prepareAhead : undefined).toStrictEqual({
      count: 0,
      states: ['red', 'green'],
      everySeconds: 120,
      maxAgeMinutes: 180,
      minFreeGb: 40,
    });
  });
});
