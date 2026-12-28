import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { finishTailIn } from '../src/cli-config-tail.ts';

function tailOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.finishTail : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key finishTail: unit tests generated from this BDD description: Given the text of a config file with or without the key finishTail, When the start decodes the config, Then a missing key leaves the field out so the code default keeps the tail inside the slot, an empty section gives the default that is off, the flags detach and scratches are kept as written (CFTL-01, CFTL-02); a section that is no object names finishTail and a flag that is no boolean names finishTail.detach (CFTL-03, CFTL-04); and the file of the repository turns the detached tail on (CFTL-05)', () => {
  it('[CFTL-01] a config with no finishTail key has no field, and an empty section gives detach false (valid)', () => {
    expect(tailOf({})).toBeUndefined();
    expect(tailOf({ finishTail: {} })).toStrictEqual({ detach: false });
    expect(finishTailIn({}, [])).toStrictEqual({});
  });

  it('[CFTL-02] the flag detach is kept as written (valid)', () => {
    expect(tailOf({ finishTail: { detach: true } })).toStrictEqual({ detach: true });
    expect(tailOf({ finishTail: { detach: false } })).toStrictEqual({ detach: false });
    const both = { detach: true, scratches: true };
    expect(tailOf({ finishTail: both })).toStrictEqual(both);
    expect(tailOf({ finishTail: { detach: true, scratches: false } })).toStrictEqual({
      detach: true,
    });
  });

  it('[CFTL-03] a section that is no object is refused with finishTail named (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ finishTail: value })).toBe('the config file has no valid finishTail');
    }
  });

  it('[CFTL-04] a flag that is no boolean is refused with finishTail.detach named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(messageOf({ finishTail: { detach: value } })).toBe(
        'the config file has no valid finishTail.detach',
      );
    }
    expect(messageOf({ finishTail: { scratches: 'yes' } })).toBe(
      'the config file has no valid finishTail.scratches',
    );
    const problems: string[] = [];
    expect(finishTailIn({ finishTail: { detach: 'yes' } }, problems)).toStrictEqual({});
    expect(problems).toStrictEqual(['finishTail.detach']);
  });

  it('[CFTL-05] the repository config turns the detached tail on (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.finishTail : undefined).toStrictEqual({
      detach: true,
      scratches: true,
    });
  });
});
