import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const FILE = 'rstest-one-way.spec.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1808-1',
    file: FILE,
    title: 'toEqual on a primitive is reported by rslint',
    rules: { rslint: 'rstest/prefer-to-be' },
  },
  {
    id: 'LH-1808-2',
    file: FILE,
    title: 'toEqual on an object is reported by rslint',
    rules: { rslint: 'rstest/prefer-strict-equal' },
  },
  {
    id: 'LH-1808-3',
    file: FILE,
    title: 'a length read compared with toBe is reported by rslint',
    rules: { rslint: 'rstest/prefer-to-have-length' },
  },
  {
    id: 'LH-1808-4',
    file: FILE,
    title: 'test inside a describe is reported by rslint',
    rules: { rslint: 'rstest/consistent-test-it' },
  },
  {
    id: 'LH-1808-5',
    file: FILE,
    title: 'an alias matcher is reported by rslint',
    rules: { rslint: 'rstest/no-alias-methods' },
  },
  {
    id: 'LH-1808-6',
    file: FILE,
    title: 'two beforeEach in one describe are reported by rslint',
    rules: { rslint: 'rstest/no-duplicate-hooks' },
  },
  {
    id: 'LH-1808-7',
    file: FILE,
    title: 'an empty test title is reported by rslint',
    rules: { rslint: 'rstest/valid-title' },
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
