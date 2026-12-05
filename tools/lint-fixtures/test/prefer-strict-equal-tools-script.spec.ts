import path from 'node:path';
import { Rslint } from '@rslint/core';
import { afterAll, describe, expect, it } from '@rstest/core';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const PROBE_FILE = 'tools/scripts/test/prefer-strict-equal-probe.spec.ts';
const HEADER = "import { describe, expect, it } from '@rstest/core';\n";
const RULE_ID = 'rstest/prefer-strict-equal';

const rslint = new Rslint({ cwd: repoRoot, overrideConfigFile: 'rslint.config.ts' });

const reportedRules = async (body: string): Promise<readonly string[]> => {
  const code = `${HEADER}describe('probe', () => {\n  it('checks', async () => {\n    ${body}\n  });\n});\n`;
  const results = await rslint.lintText(code, { filePath: PROBE_FILE });
  return (results[0]?.messages ?? []).map((message) => message.ruleId ?? '');
};

describe('prefer-strict-equal in the tools script tests', () => {
  afterAll(async () => {
    await rslint.close();
  });

  it('[LH-1855-1] a toEqual call in a tools script test file is reported by rstest/prefer-strict-equal', async () => {
    const rules = await reportedRules('expect({ a: 1 }).toEqual({ a: 1 });');
    expect(rules.filter((rule) => rule === RULE_ID)).toHaveLength(1);
  });

  it('[LH-1855-2] [regression] a toStrictEqual call in a tools script test file is not reported', async () => {
    const rules = await reportedRules('expect({ a: 1 }).toStrictEqual({ a: 1 });');
    expect(rules).not.toContain(RULE_ID);
  });

  it('[LH-1855-3] a toEqual call after resolves in a tools script test file is reported', async () => {
    const rules = await reportedRules('await expect(Promise.resolve(1)).resolves.toEqual(1);');
    expect(rules).toContain(RULE_ID);
  });
});
