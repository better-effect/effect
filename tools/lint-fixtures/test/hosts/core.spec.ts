import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { HOSTS, expectRowReported, fixturesRoot, loadRuns, repoRoot } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const CAUSE_RULE = 'preserve-caught-error';
const RETHROW_FILE = path.join(repoRoot, fixturesRoot, 'violations/preserve-caught-error.ts');

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-09',
    file: 'eval-call.ts',
    title: 'direct eval is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-eval)',
      eslint: 'no-eval',
    },
  },
  {
    id: 'LH-10',
    file: 'function-constructor.ts',
    title: 'Function constructor is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-new-func)',
      eslint: 'no-new-func',
    },
  },
  {
    id: 'LH-11',
    file: 'implied-eval.ts',
    title: 'string handler of setTimeout is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-12',
    file: 'implied-eval-interval.ts',
    title: 'string handler of setInterval is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-1798-02',
    file: 'console-call.ts',
    title: 'console call in package source is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-console' },
  },
  {
    id: 'LH-1798-03',
    file: 'let-never-reassigned.ts',
    title: '[regression] let that is never reassigned is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'prefer-const' },
  },
  {
    id: 'LH-1792-2',
    file: 'promise-executor-return.ts',
    title: 'a promise executor that returns a value is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'eslint(no-promise-executor-return)', eslint: 'no-promise-executor-return' },
  },
  {
    id: 'LH-1792-3',
    file: 'unsafe-finally.ts',
    title: '[regression] a return inside finally is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'eslint(no-unsafe-finally)', eslint: 'no-unsafe-finally' },
  },
  {
    id: 'LH-1793-1',
    file: 'param-reassign.ts',
    title: 'assignment to a parameter is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-param-reassign' },
  },
  {
    id: 'LH-1793-2',
    file: 'loose-equality.ts',
    title: 'loose equality is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'eqeqeq' },
  },
  {
    id: 'LH-1793-3',
    file: 'template-curly.ts',
    title: 'placeholder text in a plain string is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-template-curly-in-string' },
  },
  {
    id: 'LH-1795-1',
    file: 'multiple-resolved.ts',
    title: 'a promise resolved twice is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'promise/no-multiple-resolved' },
  },
  {
    id: 'LH-1795-2',
    file: 'accumulating-spread.ts',
    title: 'a spread of the reduce accumulator is reported by oxlint',
    owner: 'oxlint',
    rules: { oxlint: 'oxc(no-accumulating-spread)' },
  },
  {
    id: 'LH-1797-01',
    file: 'file-wide-disable.ts',
    title: 'rule-named file-wide disable is reported by oxlint',
    owner: 'oxlint',
    rules: { oxlint: 'local(no-file-wide-disable)' },
  },
  {
    id: 'LH-1797-02',
    file: 'abusive-disable.ts',
    title: 'blanket oxlint-disable is reported by oxlint',
    owner: 'oxlint',
    rules: { oxlint: 'unicorn(no-abusive-eslint-disable)' },
  },
  {
    id: 'LH-1804-01',
    file: 'object-shorthand.ts',
    title: 'a property written name: name is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'object-shorthand' },
  },
  {
    id: 'LH-1804-02',
    file: 'prefer-template.ts',
    title: 'string concatenation with a variable is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'prefer-template' },
  },
  {
    id: 'LH-1804-03',
    file: 'object-has-own.ts',
    title: 'hasOwnProperty through the prototype is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'prefer-object-has-own' },
  },
  {
    id: 'LH-1804-04',
    file: 'logical-assignment.ts',
    title: 'a = a || b is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'logical-assignment-operators' },
  },
  {
    id: 'LH-1804-05',
    file: 'nested-ternary.ts',
    title: 'a nested conditional expression is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-nested-ternary' },
  },
  {
    id: 'LH-1804-06',
    file: 'return-assign.ts',
    title: 'an assignment in a return statement is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-return-assign' },
  },
  {
    id: 'LH-1804-07',
    file: 'sequences.ts',
    title: 'the comma operator is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-sequences' },
  },
  {
    id: 'LH-1804-08',
    file: 'multi-assign.ts',
    title: 'a chained assignment is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-multi-assign' },
  },
  {
    id: 'LH-1804-09',
    file: 'labels.ts',
    title: 'a labeled statement is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-labels' },
  },
  {
    id: 'LH-1804-10',
    file: 'implicit-coercion.ts',
    title: 'double negation is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-implicit-coercion' },
  },
  {
    id: 'LH-1804-11',
    file: 'yoda.ts',
    title: 'a comparison with the literal first is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'yoda' },
  },
  {
    id: 'LH-1804-12',
    file: 'else-return.ts',
    title: 'an else after a return is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-else-return' },
  },
  {
    id: 'LH-1804-13',
    file: 'lonely-if.ts',
    title: 'an if alone in an else block is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-lonely-if' },
  },
  {
    id: 'LH-1804-14',
    file: 'useless-return.ts',
    title: 'a return with no value at the end of a function is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-useless-return' },
  },
  {
    id: 'LH-1804-15',
    file: 'array-callback-return.ts',
    title: 'a map callback that returns nothing is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'array-callback-return' },
  },
  {
    id: 'LH-1804-16',
    file: 'self-compare.ts',
    title: 'comparing a value with itself is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'no-self-compare' },
  },
  {
    id: 'LH-1804-17',
    file: 'radix.ts',
    title: 'parseInt without a radix is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'radix' },
  },
  {
    id: 'LH-1804-18',
    file: 'symbol-description.ts',
    title: 'Symbol without a description is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'symbol-description' },
  },
];

const rethrowText = (options: string): string =>
  [
    'export const readJson = (text: string): unknown => {',
    '  try {',
    '    return JSON.parse(text);',
    '  } catch (error) {',
    `    throw new TypeError('invalid json'${options});`,
    '  }',
    '};',
    '',
  ].join('\n');

const causeFindings = async (text: string): Promise<readonly (string | null)[]> => {
  const eslint = new ESLint({
    cwd: repoRoot,
    ruleFilter: ({ ruleId }) => ruleId === CAUSE_RULE,
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  });
  const results = await eslint.lintText(text, { filePath: RETHROW_FILE });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId));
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

  it('[LH-1792-1] [regression] a rethrow in catch without the cause is reported by eslint', async () => {
    expect(await causeFindings(rethrowText(''))).toStrictEqual([CAUSE_RULE]);
  });

  it('[LH-1792-4] [regression] a rethrow in catch with the cause is not reported', async () => {
    expect(await causeFindings(rethrowText(', { cause: error }'))).toStrictEqual([]);
  });
});
