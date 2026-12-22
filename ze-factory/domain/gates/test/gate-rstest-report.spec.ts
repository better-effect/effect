import { describe, expect, it } from '@rstest/core';
import { readReport, rerunVerdict } from '../src/gate-rstest-report.ts';
import { OUTSIDE_SPEC, assertion, passReportOf, reportOf } from './support/gate-logs.ts';

const PATHS = ['test/a.spec.ts', 'test/b.spec.ts'];

function linesOf(text: string): readonly string[] {
  return text.split('\n');
}

describe('the rstest report of a rerun: unit tests generated from this BDD description: Given the report that rstest prints for a rerun of spec files, When the gate reads it, Then the counts and the list of passed files are read (GRR-01), the rerun passes only when it ran tests, failed none and lists every rerun file (GRR-02), and a report with a failure is failed and a log with no report or no test is unread (GRR-03)', () => {
  it('[GRR-01] the counts and the passed files of a report are read (valid)', () => {
    const read = readReport(linesOf(passReportOf(PATHS, 6)));
    expect(read.counts).toStrictEqual({ tests: 6, failedTests: 0, testFiles: 2, failedFiles: 0 });
    expect(read.passedPaths).toStrictEqual(PATHS);
  });

  it('[GRR-02] a rerun passes when it ran tests, failed none and lists every file (valid)', () => {
    expect(rerunVerdict(linesOf(passReportOf(PATHS)), PATHS)).toBe('passed');
  });

  it('[GRR-03] a report with a failure is failed, and a log with no report, no test or a missing file is unread (invalid, exceptional)', () => {
    expect(rerunVerdict(linesOf(reportOf([assertion(OUTSIDE_SPEC)])), [OUTSIDE_SPEC])).toBe(
      'failed',
    );
    expect(rerunVerdict(linesOf('nothing useful'), PATHS)).toBe('unread');
    expect(rerunVerdict(linesOf(passReportOf([], 0)), PATHS)).toBe('unread');
    expect(rerunVerdict(linesOf(passReportOf([PATHS[0] ?? ''])), PATHS)).toBe('unread');
  });
});
