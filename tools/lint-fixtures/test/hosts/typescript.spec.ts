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
    id: 'LH-19',
    file: 'strict-boolean-string.ts',
    title: 'a string used as a condition is reported by the typed hosts',
    rules: {
      rslint: '@typescript-eslint/strict-boolean-expressions',
      eslint: '@typescript-eslint/strict-boolean-expressions',
    },
  },
  {
    id: 'LH-20',
    file: 'strict-boolean-nullable.ts',
    title: 'a nullable boolean used as a condition is reported by the typed hosts',
    rules: {
      rslint: '@typescript-eslint/strict-boolean-expressions',
      eslint: '@typescript-eslint/strict-boolean-expressions',
    },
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
