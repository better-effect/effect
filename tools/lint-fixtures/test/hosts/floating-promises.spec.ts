import { beforeAll, describe, it } from '@rstest/core';
import { HOSTS, expectRowReported, loadRuns } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1785-1',
    file: 'floating-void.ts',
    title: 'void in front of a promise is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/no-floating-promises' },
  },
  {
    id: 'LH-1785-2',
    file: 'floating-iife.ts',
    title: '[regression] a bare async IIFE is reported by eslint',
    owner: 'eslint',
    rules: { eslint: '@typescript-eslint/no-floating-promises' },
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
