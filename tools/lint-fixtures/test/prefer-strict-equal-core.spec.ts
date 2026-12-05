import path from 'node:path';
import { Rslint } from '@rslint/core';
import { afterAll, describe, expect, it } from '@rstest/core';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const PROBE_FILE = 'packages/core/test/prefer-strict-equal-probe.spec.ts';
const RULE_ID = 'rstest/prefer-strict-equal';
const HEADER = "import { describe, expect, it } from '@rstest/core';\n";

const rslint = new Rslint({ cwd: repoRoot, overrideConfigFile: 'rslint.config.ts' });

const ruleIdsFor = async (body: string): Promise<string[]> => {
  const code = `${HEADER}describe('probe', () => {\n  it('checks', async () => {\n    ${body}\n  });\n});\n`;
  const results = await rslint.lintText(code, { filePath: PROBE_FILE });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId ?? ''));
};

describe('prefer-strict-equal in the core tests', () => {
  afterAll(async () => {
    await rslint.close();
  });

  it('[LH-1852-1] a toEqual call in a core test file is reported by rstest/prefer-strict-equal', async () => {
    expect(await ruleIdsFor('expect({ a: 1 }).toEqual({ a: 1 });')).toStrictEqual([RULE_ID]);
  });

  it('[LH-1852-2] [regression] a toStrictEqual call in a core test file is not reported', async () => {
    expect(await ruleIdsFor('expect({ a: 1 }).toStrictEqual({ a: 1 });')).not.toContain(RULE_ID);
  });

  it('[LH-1852-3] a toEqual call after resolves in a core test file is reported', async () => {
    expect(await ruleIdsFor('await expect(Promise.resolve(1)).resolves.toEqual(1);')).toStrictEqual(
      [RULE_ID],
    );
  });
});
