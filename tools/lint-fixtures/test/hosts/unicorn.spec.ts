import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1798-05',
    file: 'number-global.ts',
    title: 'global isNaN call is reported by eslint',
    rules: { eslint: 'unicorn/prefer-number-properties' },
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
