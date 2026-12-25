import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { mergedOptions } from '../src/check/presets.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

const RULE = '@better-effect/airlock-at-edges';
const SOURCE = [
  "import { airlock } from '@better-effect/core';",
  "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });",
  '',
].join('\n');
const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const PLAIN_TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, noEmit: true } });
const OPTIONS = { strict: false, json: false } as const;

afterAll(cleanupProjects);

describe('check: airlock-at-edges of the strict preset', () => {
  it(
    '[CSA-01] a root recipe passes and an inline airlock in src is a finding',
    async () => {
      const dir = await makeProject({
        'package.json': PACKAGE,
        'tsconfig.json': PLAIN_TSCONFIG,
        'airlocks/http.ts': SOURCE,
        'src/memo.ts': SOURCE,
      });
      const result = await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
      const files = result.findings
        .filter((finding) => finding.rule === RULE)
        .map((finding) => finding.file);
      expect(files).toStrictEqual(['src/memo.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CSA-02] mergedOptions keeps the options of a rule entry and skips a bare level', () => {
    const rules = { '@better-effect/a': ['error', { max: 1 }], '@better-effect/b': 'error' };
    const plugin = { configs: { strict: [{ rules }] } };
    expect([...mergedOptions(plugin, ['strict'])]).toStrictEqual([['a', [{ max: 1 }]]]);
    expect(mergedOptions({}, ['strict']).size).toBe(0);
  });
});
