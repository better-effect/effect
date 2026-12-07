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
    id: 'LH-1800-01',
    file: 'dot-notation.ts',
    title: 'known property in bracket form is reported by rslint',
    rules: { rslint: '@typescript-eslint/dot-notation' },
  },
  {
    id: 'LH-1788',
    file: 'method-signature-style.ts',
    title: 'a method signature in an interface is reported by every host',
    rules: {
      oxlint: 'typescript(method-signature-style)',
      rslint: '@typescript-eslint/method-signature-style',
      eslint: '@typescript-eslint/method-signature-style',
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
