import { beforeAll, describe, it } from '@rstest/core';
import { HOSTS, expectRowReported, loadRuns } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1807-01',
    file: 'process-exit.ts',
    title: 'process.exit is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'node/no-process-exit' },
  },
  {
    id: 'LH-1807-02',
    file: 'deprecated-api.ts',
    title: 'a deprecated Node API is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'node/no-deprecated-api' },
  },
  {
    id: 'LH-1807-03',
    file: 'unsupported-node-builtin.ts',
    title: 'a Node builtin newer than the package floor is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'node/no-unsupported-features/node-builtins' },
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
