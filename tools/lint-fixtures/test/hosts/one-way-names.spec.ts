import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1799-01',
    file: 'shadowed-name.ts',
    title: 'inner name that repeats an outer name is reported by rslint',
    rules: { rslint: '@typescript-eslint/no-shadow' },
  },
  {
    id: 'LH-1799-02',
    file: 'private-never-reassigned.ts',
    title: 'private field that is never reassigned is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-readonly' },
  },
  {
    id: 'LH-1799-03',
    file: 'optional-chain-guard.ts',
    title: 'and-chain guard is reported by rslint',
    rules: { rslint: '@typescript-eslint/prefer-optional-chain' },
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
