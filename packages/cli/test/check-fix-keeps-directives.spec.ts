import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const FILE = 'src/a.ts';
const BLOCK = '/* eslint-disable no-restricted-syntax -- the fixture needs this syntax */\n';
const NEXT_LINE = '// eslint-disable-next-line no-new-func -- the fixture generates code\n';
const MIXED =
  '// eslint-disable-next-line @better-effect/no-duration-string, no-new-func -- the fixture generates code\n';
const MAKE = "export const make = new Function('return 1');\n";
const DURATION = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');
const quiet: Ports = {
  ...realPorts,
  exec: {
    run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
  },
};

afterAll(cleanupProjects);

async function fix(
  source: string,
): Promise<{ readonly text: string; readonly lines: readonly string[] }> {
  const dir = await makeProject({ 'package.json': PACKAGE, [FILE]: source });
  const outcome = await valueOfOp(
    runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quiet, {}),
  );
  return { text: await readFileText(dir, FILE), lines: outcome.lines };
}

describe('check --fix keeps the disable comments of other rules', () => {
  const KEPT: readonly (readonly [string, string, string])[] = [
    [
      'KD-01',
      'a file-wide comment for a rule that check does not run',
      `${BLOCK}export const b = 1;\n`,
    ],
    ['KD-02', 'a next-line comment for a rule that check does not run', `${NEXT_LINE}${MAKE}`],
    ['KD-03', 'a comment that names a rule of the tool and another rule', `${MIXED}${MAKE}`],
  ];
  for (const [id, title, source] of KEPT) {
    it(
      `[${id}] [regression] keeps ${title}`,
      async () => {
        const result = await fix(source);
        expect(result.text).toBe(source);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[KD-04] [regression] applies a mechanical fix below a kept comment',
    async () => {
      const result = await fix(`${BLOCK}${DURATION}`);
      expect(result.text).toBe(`${BLOCK}${DURATION.replace("'5 seconds'", '5_000')}`);
      expect(result.lines[0]).toBe('fixed: src/a.ts (lint)');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
