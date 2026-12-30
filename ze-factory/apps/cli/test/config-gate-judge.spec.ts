import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { readSection } from '../src/cli-config-sections.ts';

function judgeOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.gateJudge : found.error.message;
}

describe('config key gateJudge: unit tests generated from this BDD description: Given the text of a config file with or without the key gateJudge, When the start decodes the config, Then a missing key gives no field and an empty section is off (CFGJ-01), the flag is kept as written (CFGJ-02), a wrong section or flag is refused by its name (CFGJ-03), and the file of the repository turns it on (CFGJ-04)', () => {
  it('[CFGJ-01] no key gives no field, and an empty section is off (valid)', () => {
    expect(judgeOf({})).toBeUndefined();
    expect(judgeOf({ gateJudge: {} })).toStrictEqual({ exact: false });
  });

  it('[CFGJ-02] the flag is kept as written (valid)', () => {
    expect(judgeOf({ gateJudge: { exact: true } })).toStrictEqual({ exact: true });
    expect(judgeOf({ gateJudge: { exact: false } })).toStrictEqual({ exact: false });
  });

  it('[CFGJ-03] a section that is no object and a flag that is no boolean are refused by name (invalid)', () => {
    expect(judgeOf({ gateJudge: 3 })).toBe('the config file has no valid gateJudge');
    for (const exact of ['yes', 1, null, []]) {
      expect(judgeOf({ gateJudge: { exact } })).toBe(
        'the config file has no valid gateJudge.exact',
      );
    }
    const problems: string[] = [];
    expect(readSection('text', 'gateJudge', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[CFGJ-04] the config file of the repository turns the exact judge on (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(readSection(JSON.parse(readFileSync(file, 'utf8')), 'gateJudge', [])).toStrictEqual({
      gateJudge: { exact: true },
    });
  });
});
