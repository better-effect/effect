import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readSection } from '../src/cli-config-sections.ts';
import { decodeConfig } from '../src/cli-config.ts';

function read(prLines: unknown): readonly [unknown, readonly string[]] {
  const problems: string[] = [];
  return [readSection({ prLines }, 'prLines', problems).prLines, problems];
}

describe('config key prLines: unit tests generated from this BDD description: Given a config with or without the key prLines, When the start decodes it, Then a missing key has no field, an empty section gives 0 minutes, a whole number from 0 is kept, a wrong value is refused and named, and the file of the repository sets 15 minutes', () => {
  it('[CPRL-01] a missing key has no field, an empty section gives 0, and a whole number from 0 is kept (valid)', () => {
    expect(readSection({}, 'prLines', [])).toStrictEqual({});
    expect(read({})).toStrictEqual([{ everyMinutes: 0 }, []]);
    expect(read({ everyMinutes: 0 })).toStrictEqual([{ everyMinutes: 0 }, []]);
    expect(read({ everyMinutes: 30 })).toStrictEqual([{ everyMinutes: 30 }, []]);
  });

  it('[CPRL-02] a section that is no object and a value that is no whole number from 0 are named (invalid)', () => {
    for (const section of [3, 'on', null, []]) expect(read(section)[1]).toStrictEqual(['prLines']);
    for (const everyMinutes of [-1, 1.5, '3', null]) {
      expect(read({ everyMinutes })[1]).toStrictEqual(['prLines.everyMinutes']);
    }
  });

  it('[CPRL-03] the repository config sets 15 minutes (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.prLines : undefined).toStrictEqual({
      everyMinutes: 15,
    });
  });
});
