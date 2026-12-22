import { describe, expect, it } from '@rstest/core';
import { readReport, rerunVerdict } from '../src/gate-rstest-report.ts';
import { rstestFixture } from './support/rstest-fixtures.ts';

function linesOf(name: Parameters<typeof rstestFixture>[0]): readonly string[] {
  return rstestFixture(name).split(/\r?\n/u);
}

describe('the rstest md report as real rstest 0.12.6 prints it: unit tests generated from this BDD description: Given recorded outputs of the real rstest in a temp package, When the report is read for a rerun verdict, Then a run with a failing and a passing file reads the failure and the counts of both files and lists no passed path (RRS-01), a run of 61 tests in two files whose Passed list stops at 50 tests is a passed rerun (RRS-02), a plain reporter output has no counts (RRS-03), a run with no file that matched is a rerun that is not read as passed (RRS-04), and a passing file next to a filter that matched nothing counts one file (RRS-05)', () => {
  it('[RRS-01] a failing file next to a passing file: one failure, two files in the counts, no Passed list (valid)', () => {
    const read = readReport(linesOf('fail-and-pass-in-one-run.md'));
    expect(read.failures.map((one) => one.path)).toStrictEqual(['test/c.spec.ts']);
    expect(read.counts).toStrictEqual({ tests: 2, failedTests: 1, testFiles: 2, failedFiles: 1 });
  });

  it('[RRS-02] two files and 61 tests with the Passed list cut at 50 tests is a passed rerun of both paths (valid)', () => {
    expect(
      rerunVerdict(readReport(linesOf('two-files-61-tests-list-cut.md')), [
        'test/a.spec.ts',
        'test/b.spec.ts',
      ]),
    ).toBe('passed');
  });

  it('[RRS-03] the plain reporter prints no counts and the rerun is unread (invalid)', () => {
    expect(readReport(linesOf('plain-reporter-pass')).counts).toBeUndefined();
    expect(rerunVerdict(readReport(linesOf('plain-reporter-pass')), ['test/b.spec.ts'])).toBe(
      'unread',
    );
  });

  it('[RRS-04] a filter that matched no file counts no file and the rerun is unread (exceptional)', () => {
    const read = readReport(linesOf('no-file-matched.md'));
    expect(read.counts?.testFiles).toBe(0);
    expect(rerunVerdict(readReport(linesOf('no-file-matched.md')), ['test/nosuch.spec.ts'])).toBe(
      'unread',
    );
  });

  it('[RRS-05] a passing file next to a filter that matched nothing counts one file (valid)', () => {
    expect(readReport(linesOf('pass-and-no-match.md')).counts?.testFiles).toBe(1);
    expect(rerunVerdict(readReport(linesOf('pass-and-no-match.md')), ['test/b.spec.ts'])).toBe(
      'passed',
    );
    expect(
      rerunVerdict(readReport(linesOf('pass-and-no-match.md')), [
        'test/b.spec.ts',
        'test/nosuch.spec.ts',
      ]),
    ).toBe('unread');
  });
});
