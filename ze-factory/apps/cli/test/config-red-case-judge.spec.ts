import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { redCaseJudgeIn } from '../src/cli-config-red-case-judge.ts';

function judgeOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.redCaseJudge : found.error.message;
}

describe('config key redCaseJudge: unit tests generated from this BDD description: Given the text of a config file with or without the key redCaseJudge, When the start decodes the config, Then a missing key gives no field and the judge is off (CFRJ-01), a section turns it on and keeps the patterns of the folders with shared ids (CFRJ-02), a wrong section and a wrong pattern are refused by name (CFRJ-03), and the file of the repository turns it on (CFRJ-04)', () => {
  it('[CFRJ-01] no key gives no field, and a root that is no object gives none (valid)', () => {
    expect(judgeOf({})).toBeUndefined();
    const problems: string[] = [];
    expect(redCaseJudgeIn('text', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[CFRJ-02] an empty section is on with no shared folder, and patterns are kept as written (valid)', () => {
    expect(judgeOf({ redCaseJudge: {} })).toStrictEqual({ sharedIds: [] });
    expect(judgeOf({ redCaseJudge: { sharedIds: ['^a/'] } })).toStrictEqual({ sharedIds: ['^a/'] });
  });

  it('[CFRJ-03] a section that is no object, a list that is none and a broken pattern are refused by name (invalid)', () => {
    expect(judgeOf({ redCaseJudge: true })).toBe('the config file has no valid redCaseJudge');
    for (const sharedIds of ['^a/', ['('], [''], [1]]) {
      expect(judgeOf({ redCaseJudge: { sharedIds } })).toBe(
        'the config file has no valid redCaseJudge.sharedIds',
      );
    }
  });

  it('[CFRJ-04] the config file of the repository turns the judge on (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(redCaseJudgeIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      redCaseJudge: { sharedIds: ['^packages/lint/test/(?:rules|kit)/'] },
    });
  });
});
