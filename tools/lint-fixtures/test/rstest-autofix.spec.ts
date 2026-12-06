import path from 'node:path';
import { Rslint } from '@rslint/core';
import { afterAll, describe, expect, it } from '@rstest/core';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const PROBE_FILE = 'tools/lint-fixtures/test/autofix-probe.spec.ts';
const HEADER = "import { describe, expect, it } from '@rstest/core';\n";

const rslint = new Rslint({ cwd: repoRoot, overrideConfigFile: 'rslint.config.ts', fix: true });

const fixed = async (body: string): Promise<string> => {
  const code = `${HEADER}describe('probe', () => {\n  it('checks', () => {\n    ${body}\n  });\n});\n`;
  const results = await rslint.lintText(code, { filePath: PROBE_FILE });
  return results[0]?.output ?? code;
};

describe('rstest autofix', () => {
  afterAll(async () => {
    await rslint.close();
  });

  it('[LH-1808-8] a toEqual on a boolean is rewritten to toBe', async () => {
    expect(await fixed('expect(1 === 1).toEqual(true);')).toContain('.toBe(true)');
  });

  it('[LH-1808-9] a length read is rewritten to toHaveLength', async () => {
    expect(await fixed('expect([1].length).toBe(1);')).toContain('toHaveLength(1)');
  });

  it('[LH-1808-10] [regression] a clean file comes back unchanged', async () => {
    const body = 'expect([1]).toHaveLength(1);';
    const code = `${HEADER}describe('probe', () => {\n  it('checks', () => {\n    ${body}\n  });\n});\n`;
    expect(await fixed(body)).toStrictEqual(code);
  });
});
