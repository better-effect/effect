import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const FILE = 'rstest-test-rules.spec.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1796-1',
    file: FILE,
    title: 'a focused test is reported by rslint',
    rules: { rslint: 'rstest/no-focused-tests' },
  },
  {
    id: 'LH-1796-2',
    file: FILE,
    title: 'a skipped test is reported by rslint',
    rules: { rslint: 'rstest/no-disabled-tests' },
  },
  {
    id: 'LH-1796-3',
    file: FILE,
    title: 'a test without an expect is reported by rslint',
    rules: { rslint: 'rstest/expect-expect' },
  },
  {
    id: 'LH-1796-4',
    file: FILE,
    title: 'an assertion on a promise that is not awaited is reported by rslint',
    rules: { rslint: 'rstest/valid-expect' },
  },
  {
    id: 'LH-1796-5',
    file: FILE,
    title: 'an expect inside an unreturned promise chain is reported by rslint',
    rules: { rslint: 'rstest/valid-expect-in-promise' },
  },
  {
    id: 'LH-1796-6',
    file: FILE,
    title: 'an expect outside a test is reported by rslint',
    rules: { rslint: 'rstest/no-standalone-expect' },
  },
  {
    id: 'LH-1796-7',
    file: FILE,
    title: 'an expect behind a condition is reported by rslint',
    rules: { rslint: 'rstest/no-conditional-expect' },
  },
  {
    id: 'LH-1796-8',
    file: FILE,
    title: 'a commented-out test is reported by rslint',
    rules: { rslint: 'rstest/no-commented-out-tests' },
  },
  {
    id: 'LH-1796-9',
    file: FILE,
    title: 'an expect.poll that is not awaited is reported by rslint',
    rules: { rslint: 'rstest/require-awaited-expect-poll' },
  },
  {
    id: 'LH-1796-10',
    file: FILE,
    title: 'toThrow without a message is reported by rslint',
    rules: { rslint: 'rstest/require-to-throw-message' },
  },
  {
    id: 'LH-1796-11',
    file: FILE,
    title: 'two tests with one title are reported by rslint',
    rules: { rslint: 'rstest/no-identical-title' },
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
