import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { HOSTS, expectRowReported, fixturesRoot, loadRuns, repoRoot } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const STRICT_BOOLEAN_RULE = '@typescript-eslint/strict-boolean-expressions';
const TYPED_LINT_TIMEOUT_MS = 180_000;
const NULLABLE_BOOLEAN_SOURCE = [
  "export const ready = (flag: boolean | undefined): string => (flag ? 'yes' : 'no');",
  '',
  'export function volume(options: { readonly quiet?: boolean }): string {',
  "  if (options.quiet) return 'quiet';",
  "  return 'loud';",
  '}',
  '',
  'export function answer(flag: boolean | null): string {',
  "  if (flag) return 'yes';",
  "  return 'no';",
  '}',
  '',
].join('\n');

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-04',
    file: 'value-import-of-type.ts',
    title: 'value import used only as a type is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(consistent-type-imports)',
      eslint: '@typescript-eslint/consistent-type-imports',
    },
  },
  {
    id: 'LH-05',
    file: 'explicit-any.ts',
    title: 'explicit any is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(no-explicit-any)',
      eslint: '@typescript-eslint/no-explicit-any',
    },
  },
  {
    id: 'LH-06',
    file: 'non-null-assertion.ts',
    title: 'non-null assertion is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(no-non-null-assertion)',
      eslint: '@typescript-eslint/no-non-null-assertion',
    },
  },
  {
    id: 'LH-1787',
    file: 'prefer-nullish-coalescing.ts',
    title: '[regression] a nullable default written with || is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(prefer-nullish-coalescing)',
      eslint: '@typescript-eslint/prefer-nullish-coalescing',
    },
  },
  {
    id: 'LH-1800-01',
    file: 'dot-notation.ts',
    title: 'known property in bracket form is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/dot-notation' },
  },
  {
    id: 'LH-1782-01',
    file: 'switch-missing-member.ts',
    title: 'a union switch that leaves out a member is reported by the typed hosts',
    owner: 'eslint',
    rules: {
      eslint: '@typescript-eslint/switch-exhaustiveness-check',
    },
  },
  {
    id: 'LH-1782-02',
    file: 'switch-default-hides-member.ts',
    title: 'a default does not stand in for a missing union member',
    owner: 'eslint',
    rules: {
      eslint: '@typescript-eslint/switch-exhaustiveness-check',
    },
  },
  {
    id: 'LH-1782-03',
    file: 'switch-non-union.ts',
    title: 'a switch on a non-union value without a default is reported by the typed hosts',
    owner: 'eslint',
    rules: {
      eslint: '@typescript-eslint/switch-exhaustiveness-check',
    },
  },
  {
    id: 'LH-1788',
    file: 'method-signature-style.ts',
    title: 'a method signature in an interface is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(method-signature-style)',
      eslint: '@typescript-eslint/method-signature-style',
    },
  },
  {
    id: 'LH-1937',
    file: 'promise-without-async.ts',
    title: 'a function that returns a promise without async is reported by the typed host',
    owner: 'eslint',
    rules: {
      eslint: '@typescript-eslint/promise-function-async',
    },
  },
  {
    id: 'LH-1789',
    file: 'require-array-sort-compare.ts',
    title: 'sorting numbers without a compare function is reported by eslint',
    owner: 'eslint',
    rules: {
      eslint: '@typescript-eslint/require-array-sort-compare',
    },
  },
  {
    id: 'LH-17',
    file: 'type-assertion.ts',
    title: 'type assertion is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'typescript(consistent-type-assertions)',
      eslint: '@typescript-eslint/consistent-type-assertions',
    },
  },
  {
    id: 'LH-19',
    file: 'strict-boolean-string.ts',
    title: 'a string used as a condition is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/strict-boolean-expressions' },
  },
  {
    id: 'LH-20',
    file: 'strict-boolean-nullable.ts',
    title: '[regression] a nullable string used as a condition is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/strict-boolean-expressions' },
  },
  {
    id: 'LH-21',
    file: 'strict-boolean-number.ts',
    title: 'a number used as a condition is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/strict-boolean-expressions' },
  },
  {
    id: 'LH-1802-01',
    file: 'index-of-check.ts',
    title: 'indexOf used to check for a value is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-includes' },
  },
  {
    id: 'LH-1802-02',
    file: 'string-slice-prefix.ts',
    title: 'slice used to check a string prefix is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-string-starts-ends-with' },
  },
  {
    id: 'LH-1802-03',
    file: 'match-for-test.ts',
    title: 'match used to test a regular expression is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-regexp-exec' },
  },
  {
    id: 'LH-1802-04',
    file: 'filter-first.ts',
    title: 'filter used to find the first item is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-find' },
  },
  {
    id: 'LH-1802-05',
    file: 'counting-loop.ts',
    title: 'a counting loop that reads array items is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-for-of' },
  },
  {
    id: 'LH-1802-06',
    file: 'call-only-interface.ts',
    title: 'an interface with only a call signature is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/prefer-function-type' },
  },
  {
    id: 'LH-1802-07',
    file: 'split-overloads.ts',
    title: 'separated overloads are reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/adjacent-overload-signatures' },
  },
  {
    id: 'LH-1802-08',
    file: 'useless-empty-export.ts',
    title: '[regression] empty export in a module with exports is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/no-useless-empty-export' },
  },
  {
    id: 'LH-1802-09',
    file: 'default-before-required.ts',
    title: 'a default parameter before a required one is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/default-param-last' },
  },
];

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, ['violations']);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }

  it(
    '[LH-4589-1] the root config accepts a condition that is a boolean or undefined, or a boolean or null',
    async () => {
      const eslint = new ESLint({
        cwd: repoRoot,
        ruleFilter: ({ ruleId }) => ruleId === STRICT_BOOLEAN_RULE,
      });
      const results = await eslint.lintText(NULLABLE_BOOLEAN_SOURCE, {
        filePath: path.join(repoRoot, fixturesRoot, 'clean/explicit-conditions.ts'),
      });
      expect(results.flatMap((result) => result.messages)).toStrictEqual([]);
    },
    TYPED_LINT_TIMEOUT_MS,
  );
});
