import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { runLintHost } from '@better-effect/tools-lint-rules/lint-host-run';
import { repoRoot } from './expectations.ts';

const FLOATING_RULE = '@typescript-eslint/no-floating-promises';
const NOT_AWAITED = 'was not awaited';
const RSTEST_BIN = path.join(repoRoot, 'node_modules/@rstest/core/bin/rstest.js');
const HOST_TIMEOUT_MS = 120_000;
const AWAITED = 'await expect.poll(() => 1).toBe(1);';
const PLAIN = 'expect.poll(() => 1).toBe(1);';
const VOIDED = 'void expect.poll(() => 1).toBe(1);';

const projects: string[] = [];

const testOf = (statement: string): string => `it('poll', async () => {\n  ${statement}\n});\n`;

const lintedRules = async (statement: string): Promise<readonly (string | null)[]> => {
  const eslint = new ESLint({
    cwd: repoRoot,
    ruleFilter: ({ ruleId }) => ruleId === FLOATING_RULE,
  });
  const source = `import { expect, it } from '@rstest/core';\n\n${testOf(statement)}`;
  const results = await eslint.lintText(source, { filePath: import.meta.filename });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId));
};

const runTest = (
  statement: string,
): { readonly status: number | null; readonly output: string } => {
  const root = mkdtempSync(path.join(tmpdir(), 'expect-poll-'));
  projects.push(root);
  writeFileSync(path.join(root, 'poll.spec.ts'), testOf(statement));
  const run = runLintHost({
    bin: process.execPath,
    args: [RSTEST_BIN, 'run', '--globals', '--root', root],
    cwd: root,
    label: 'rstest',
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
};

describe('an expect.poll that is not awaited', () => {
  afterAll(() => {
    for (const root of projects) rmSync(root, { recursive: true, force: true });
  });

  it(
    '[EP-01] [regression] ESLint reports a plain unawaited poll in a spec',
    async () => {
      expect(await lintedRules(PLAIN)).toStrictEqual([FLOATING_RULE]);
    },
    HOST_TIMEOUT_MS,
  );

  it(
    '[EP-02] [regression] ESLint reports nothing for an awaited poll',
    async () => {
      expect(await lintedRules(AWAITED)).toStrictEqual([]);
    },
    HOST_TIMEOUT_MS,
  );

  it(
    '[EP-03] [regression] rstest fails a test with a voided poll although its assertion holds',
    () => {
      const run = runTest(VOIDED);
      expect(run.status).toBe(1);
      expect(run.output).toContain(NOT_AWAITED);
    },
    HOST_TIMEOUT_MS,
  );

  it(
    '[EP-04] [regression] rstest passes the same poll when it is awaited',
    () => {
      const run = runTest(AWAITED);
      expect(run.output).not.toContain(NOT_AWAITED);
      expect(run.status).toBe(0);
    },
    HOST_TIMEOUT_MS,
  );
});
