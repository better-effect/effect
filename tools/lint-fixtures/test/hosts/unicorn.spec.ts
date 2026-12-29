import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { hostRunProblems } from '@better-effect/tools-lint-rules/lint-host-run';
import {
  CLEAN_RUN,
  HOSTS,
  expectRowReported,
  fixturesRoot,
  loadRuns,
  repoRoot,
  runHost,
} from './expectations.ts';
import type { HostRow } from './expectations.ts';

const NEW_ERROR_RULE = 'unicorn/throw-new-error';
const NAMED_ERROR_FILE = `${fixturesRoot}/clean/named-error-class.ts`;

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1798-05',
    file: 'number-global.ts',
    title: 'global isNaN call is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'unicorn/prefer-number-properties' },
  },
  {
    id: 'LH-1794-1',
    file: 'prefer-global-this.ts',
    title: 'window instead of globalThis is reported by ESLint',
    owner: 'eslint',
    rules: { eslint: 'unicorn/prefer-global-this' },
  },
  {
    id: 'LH-1794-2',
    file: 'prefer-add-event-listener.ts',
    title: 'an on-property handler is reported by ESLint',
    owner: 'eslint',
    rules: { eslint: 'unicorn/prefer-add-event-listener' },
  },
  {
    id: 'LH-1790',
    file: 'array-sort.ts',
    title: 'an in-place sort is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(no-array-sort)', eslint: 'unicorn/no-array-sort' },
  },
  {
    id: 'LH-1790-statement',
    file: 'array-sort-statement.ts',
    title: 'a sort used as a statement is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(no-array-sort)', eslint: 'unicorn/no-array-sort' },
  },
  {
    id: 'LH-1790-reverse',
    file: 'array-reverse.ts',
    title: 'an in-place reverse is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(no-array-reverse)', eslint: 'unicorn/no-array-reverse' },
  },
  {
    id: 'LH-3836-1',
    file: 'error-without-new.ts',
    title: 'an Error created without new is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(throw-new-error)', eslint: NEW_ERROR_RULE },
  },
];

const newErrorMessages = async (
  text: string,
): Promise<readonly Pick<Linter.LintMessage, 'ruleId' | 'severity'>[]> => {
  const eslint = new ESLint({
    cwd: repoRoot,
    ruleFilter: ({ ruleId }) => ruleId === NEW_ERROR_RULE,
  });
  const results = await eslint.lintText(text, { filePath: path.join(repoRoot, NAMED_ERROR_FILE) });
  return results.flatMap((result) =>
    result.messages.map(({ ruleId, severity }) => ({ ruleId, severity })),
  );
};

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, ['violations']);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }

  it('[LH-3836-2] throw Error without new is an error in a typed file', async () => {
    expect(await newErrorMessages("throw Error('x');\n")).toStrictEqual([
      { ruleId: NEW_ERROR_RULE, severity: 2 },
    ]);
  });

  it('[LH-3836-3] [regression] a class that extends NamedError is not reported', async () => {
    const run = await runHost('eslint', NAMED_ERROR_FILE);
    expect(hostRunProblems(run.result, CLEAN_RUN)).toStrictEqual([]);
    expect(run.findings.filter(({ rule }) => rule === NEW_ERROR_RULE)).toStrictEqual([]);
  });
});
