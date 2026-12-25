import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { finishPoolIn, MAX_POOL_SIZE } from '../src/cli-config-finish.ts';

function poolOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.finish : found.error.message;
}

describe('config key finish: unit tests generated from this BDD description: Given the text of a config file with or without the key finish, When the start decodes the config, Then a missing key leaves the field out, a missing part takes its default and the parts are kept as written, the word auto too (CFPL-01, CFPL-02); a section that is no object, a flag that is no boolean and a size that is no whole number of 0 to 64 are refused by name (CFPL-03, CFPL-04); and the file of the repository turns the pool on with a size that follows the team (CFPL-05)', () => {
  it('[CFPL-01] no key gives no field and an empty section gives the defaults (valid)', () => {
    expect(poolOf({})).toBeUndefined();
    expect(poolOf({ finish: {} })).toStrictEqual({ holdSlot: true, poolSize: 12 });
  });

  it('[CFPL-02] the switch and the size are kept as written (valid)', () => {
    const finish = { holdSlot: false, poolSize: 6, carryFacts: true };
    expect(poolOf({ finish })).toStrictEqual(finish);
    const auto = { holdSlot: false, poolSize: 'auto' };
    expect(poolOf({ finish: auto })).toStrictEqual(auto);
    expect(poolOf({ finish: { holdSlot: false, poolSize: 0 } })).toStrictEqual({
      holdSlot: false,
      poolSize: 0,
    });
  });

  it('[CFPL-03] a section that is no object is refused with finish named (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(poolOf({ finish: value })).toBe('the config file has no valid finish');
    }
  });

  it('[CFPL-04] a wrong flag and a wrong size are each named (exceptional)', () => {
    expect(poolOf({ finish: { holdSlot: 'no' } })).toBe(
      'the config file has no valid finish.holdSlot',
    );
    for (const poolSize of [-1, 1.5, '4', 'Auto', null, MAX_POOL_SIZE + 1]) {
      expect(poolOf({ finish: { poolSize } })).toBe('the config file has no valid finish.poolSize');
    }
    expect(poolOf({ finish: { carryFacts: 'yes' } })).toBe(
      'the config file has no valid finish.carryFacts',
    );
    const problems: string[] = [];
    expect(finishPoolIn({ finish: { holdSlot: 1, poolSize: -1 } }, problems)).toStrictEqual({});
    expect(problems).toStrictEqual(['finish.holdSlot', 'finish.poolSize']);
  });

  it('[CFPL-05] the repository config frees the slot when the result is accepted, and its spare slots follow the team (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.finish : undefined).toStrictEqual({
      holdSlot: false,
      poolSize: 'auto',
      carryFacts: true,
    });
  });
});
