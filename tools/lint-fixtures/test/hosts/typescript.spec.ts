import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-04',
    file: 'value-import-of-type.ts',
    title: 'value import used only as a type is reported by every host',
    rules: {
      oxlint: 'typescript(consistent-type-imports)',
      rslint: '@typescript-eslint/consistent-type-imports',
      eslint: '@typescript-eslint/consistent-type-imports',
    },
  },
  {
    id: 'LH-05',
    file: 'explicit-any.ts',
    title: 'explicit any is reported by every host',
    rules: {
      oxlint: 'typescript(no-explicit-any)',
      rslint: '@typescript-eslint/no-explicit-any',
      eslint: '@typescript-eslint/no-explicit-any',
    },
  },
  {
    id: 'LH-06',
    file: 'non-null-assertion.ts',
    title: 'non-null assertion is reported by every host',
    rules: {
      oxlint: 'typescript(no-non-null-assertion)',
      rslint: '@typescript-eslint/no-non-null-assertion',
      eslint: '@typescript-eslint/no-non-null-assertion',
    },
  },
  {
    id: 'LH-1787',
    file: 'prefer-nullish-coalescing.ts',
    title: 'a nullable default written with || is reported by the typed hosts',
    rules: {
      rslint: '@typescript-eslint/prefer-nullish-coalescing',
      eslint: '@typescript-eslint/prefer-nullish-coalescing',
    },
  },
  {
    id: 'LH-1802-01',
    file: 'index-of-check.ts',
    title: 'indexOf comparison is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-includes' },
  },
  {
    id: 'LH-1802-02',
    file: 'string-slice-prefix.ts',
    title: 'slice comparison is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-string-starts-ends-with' },
  },
  {
    id: 'LH-1802-03',
    file: 'match-for-test.ts',
    title: 'match used as a test is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-regexp-exec' },
  },
  {
    id: 'LH-1802-04',
    file: 'filter-first.ts',
    title: 'filter then first element is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-find' },
  },
  {
    id: 'LH-1802-05',
    file: 'counting-loop.ts',
    title: 'counting loop is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-for-of' },
  },
  {
    id: 'LH-1802-06',
    file: 'call-only-interface.ts',
    title: 'call-only interface is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-function-type' },
  },
  {
    id: 'LH-1802-07',
    file: 'split-overloads.ts',
    title: 'separated overloads are reported by rslint',
    rules: { rslint: '@typescript-eslint/adjacent-overload-signatures' },
  },
  {
    id: 'LH-1802-08',
    file: 'useless-empty-export.ts',
    title: 'empty export in a module with exports is reported by rslint',
    rules: { rslint: '@typescript-eslint/no-useless-empty-export' },
  },
  {
    id: 'LH-1802-09',
    file: 'default-before-required.ts',
    title: 'default parameter before a required one is reported by rslint',
    rules: { rslint: '@typescript-eslint/default-param-last' },
  },
];

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(hostsOf(ROWS), ['violations']);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }
});
