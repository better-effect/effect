import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../../src/index.ts';
import { branchBase } from '../support/branch-base.ts';
import { undeclaredErrorSnippets } from '../support/undeclared-errors.ts';

const FILE = 'rows.ts';
const TEXT_SOURCES: readonly string[] = [
  'packages/lint/src/catalogue/**/*.ts',
  'packages/lint/src/mapping/**/*.ts',
];

describe('the code that lint messages and replacements print', () => {
  it('[UDE-01] an op that declares its errors, or does not take fail, has no problem', () => {
    const valid = [
      "op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))",
      'op<Spec>()(async ({ fail }) => fail(e))',
      "op('stop')(async () => { throw e; })",
      'op()(async ({ use }) => use(sub))',
      '',
    ];
    expect(undeclaredErrorSnippets(FILE, valid.join('\n'))).toStrictEqual([]);
  });

  it('[UDE-02] an op that takes fail and declares no error is a problem with its line', () => {
    const snippet = 'op()(async ({ fail })';
    expect(undeclaredErrorSnippets(FILE, `\n${snippet} => fail(e))`)).toStrictEqual([
      `${FILE}:2: ${snippet} takes fail and declares no error, so fail(…) does not compile. Write op<{ errors: E }>(…)`,
    ]);
    const invalid = [
      "op('a')(async ({ fail }) => fail(e))",
      String.raw`op(\'a\')(async ({ use, fail }) => fail(e))`,
    ];
    expect(undeclaredErrorSnippets(FILE, invalid.join('\n'))).toHaveLength(2);
  });

  it('[UDE-03] each catalogue and mapping file that this branch changes prints only ops that declare their errors', () => {
    const files = globSync([...TEXT_SOURCES], { cwd: REPOSITORY_ROOT });
    expect(files).toContain('packages/lint/src/catalogue/rows/migrate/composition.ts');
    const main = branchBase();
    const problems = files.flatMap((file) => {
      const text = readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');
      const found = undeclaredErrorSnippets(file, text);
      const base = found.length === 0 ? undefined : main.textOf(file);
      return base?.kind === 'text' && base.text === text ? [] : found;
    });
    expect(problems).toStrictEqual([]);
  });
});
