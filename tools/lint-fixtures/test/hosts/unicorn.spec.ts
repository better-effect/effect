import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1798-05',
    file: 'number-global.ts',
    title: 'global isNaN call is reported by rslint',
    rules: { rslint: 'unicorn/prefer-number-properties' },
  },
  {
    id: 'LH-1794-1',
    file: 'prefer-global-this.ts',
    title: 'window instead of globalThis is reported by rslint',
    rules: { rslint: 'unicorn/prefer-global-this' },
  },
  {
    id: 'LH-1794-2',
    file: 'prefer-add-event-listener.ts',
    title: 'an on-property handler is reported by oxlint',
    rules: { oxlint: 'unicorn(prefer-add-event-listener)' },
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
