import { beforeAll, describe, it } from '@rstest/core';
import { HOSTS, expectRowReported, loadRuns } from './expectations.ts';
import type { HostRow } from './expectations.ts';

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
});
