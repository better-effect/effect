import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { readReport, rerunVerdict } from '../src/gate-rstest-report.ts';
import { OUTSIDE_SPEC, assertion, passReportOf, reportOf } from './support/gate-logs.ts';

const PATHS = ['test/a.spec.ts', 'test/b.spec.ts'];
const UNREAD = { failures: [], complete: false, counts: undefined };

function linesOf(text: string): readonly string[] {
  return text.split('\n');
}

function summaryLines(text = '{"counts":{"tests":1,"testFiles":1}}'): string[] {
  return ['## Summary', '```json', text, '```'];
}

function failRead(): never {
  return panic(new Error('summary unavailable'));
}

describe('the rstest report of a rerun', () => {
  it('[GRR-01] the counts of a report are read (valid)', () => {
    const read = readReport(linesOf(passReportOf(PATHS, 6)));
    expect(read.counts).toStrictEqual({ tests: 6, failedTests: 0, testFiles: 2, failedFiles: 0 });
  });

  it('[GRR-02] a rerun passes when it ran tests, failed none and counted a file for each path (valid)', () => {
    expect(rerunVerdict(readReport(linesOf(passReportOf(PATHS))), PATHS)).toBe('passed');
  });

  it('[GRR-03] a report with a failure is failed, and a log with no report, no test or a missing file is unread (invalid, exceptional)', () => {
    expect(
      rerunVerdict(readReport(linesOf(reportOf([assertion(OUTSIDE_SPEC)]))), [OUTSIDE_SPEC]),
    ).toBe('failed');
    expect(rerunVerdict(readReport(linesOf('nothing useful')), PATHS)).toBe('unread');
    expect(rerunVerdict(readReport(linesOf(passReportOf([], 0))), PATHS)).toBe('unread');
    expect(rerunVerdict(readReport(linesOf(passReportOf([PATHS[0] ?? '']))), PATHS)).toBe('unread');
  });

  it('[GRR-04] [regression] a fenced summary gives a complete report (valid)', () => {
    expect(readReport(summaryLines())).toStrictEqual({
      failures: [],
      complete: true,
      counts: { tests: 1, failedTests: 0, testFiles: 1, failedFiles: 0 },
    });
  });

  it('[GRR-05] [regression] malformed summary JSON leaves counts unread (invalid)', () => {
    expect(readReport(summaryLines('{'))).toStrictEqual(UNREAD);
  });

  it('[GRR-06] [regression] a proxy throws on access to slice (exceptional)', () => {
    const lines = new Proxy(summaryLines(), {
      get(target, key): unknown {
        if (key === 'slice') return failRead();
        return Reflect.get(target, key);
      },
    });
    expect(readReport(lines)).toStrictEqual(UNREAD);
  });

  it('[GRR-07] [regression] calling slice throws (exceptional)', () => {
    const lines = summaryLines();
    Object.defineProperty(lines, 'slice', { value: failRead });
    expect(readReport(lines)).toStrictEqual(UNREAD);
  });

  it('[GRR-08] [regression] joining the sliced lines throws (exceptional)', () => {
    const lines = summaryLines();
    const part = lines.slice(2, 3);
    Object.defineProperty(part, 'join', { value: failRead });
    Object.defineProperty(lines, 'slice', { value: () => part });
    expect(readReport(lines)).toStrictEqual(UNREAD);
  });
});
