/*
Feature: type-check time in the before/after harness (HM-06)
  As someone who must show that migrating did not slow the compiler down
  I want tsc run several times on each side with its own diagnostics read back
  So that check time, memory, types and instantiations are compared on stable numbers, and noise is named instead of hidden

  Background:
    Given a worktree and the compiler started through the Exec port as `tsc --noEmit --extendedDiagnostics -p <tsconfig>` in that worktree
    And times in the diagnostics block are seconds and are kept in milliseconds

  Scenario: the extendedDiagnostics block is read
    Given the text printed by tsc with Files 120, Types 17,011, Instantiations 28,812, Memory used 123456K, Check time 1.09s and Total time 1.71s
    When it is parsed
    Then the stats are files 120, types 17011, instantiations 28812, memoryKb 123456, checkTimeMs 1090 and totalTimeMs 1710

  Scenario: text without the block is an internal error
    Given tsc output that has no diagnostics block
    When it is parsed
    Then it throws a BenchError coded "typecheck/no-diagnostics" with exit code 7

  Scenario: series statistics on fixed inputs
    Given the values 10, 12, 11, 13 and 14
    When series runs
    Then n is 5, the median 12, p95 14, the median absolute deviation 1 and the coefficient of variation about 0.1179
    And the series is noisy because the coefficient is above 5 %
    And five equal values give mad 0, cv 0 and not noisy
    And an even count takes the mean of the two middle values
    And an empty list throws a RangeError

  Scenario: a stable series is measured once
    Given five runs whose check times differ by less than 5 %
    When measureTypecheck runs with 5 runs
    Then Exec ran 5 times with the worktree as working directory and --extendedDiagnostics among the arguments
    And the check time series has n 5, the median in milliseconds and is not noisy

  Scenario: a noisy series is measured again twice and then marked noisy
    Given runs whose check times keep changing by far more than 5 %
    When measureTypecheck runs with 5 runs
    Then Exec ran 15 times and the series is noisy

  Scenario: a noisy round followed by a stable one ends without the noisy mark
    Given a first round that is noisy and a second round that is stable
    When measureTypecheck runs with 5 runs
    Then Exec ran 10 times and the series is not noisy

  Scenario: a failing tsc still yields timings plus the type-error flag
    Given tsc exits with code 2 and still prints the diagnostics block
    When measureTypecheck runs
    Then the timings are reported and typeErrors is true
    And a clean tsc gives typeErrors false

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { series } from '../../src/bench/stats.ts';
import { measureTypecheck, parseExtendedDiagnostics } from '../../src/bench/typecheck.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Ports } from '../../src/ports.ts';
import { realPorts } from '../support/project.ts';

const SIDE: Worktree = { path: '/w', gitSha: 'aaa111' };

function diagnostics(checkSeconds: number, totalSeconds = checkSeconds + 0.62): string {
  return [
    'Files:                         120',
    'Lines of TypeScript:          2040',
    'Identifiers:                 80000',
    'Symbols:                     60000',
    'Types:                       17011',
    'Instantiations:              28812',
    'Memory used:               123456K',
    'Parse time:                   0.35s',
    `Check time:                   ${checkSeconds.toFixed(2)}s`,
    'Emit time:                    0.00s',
    `Total time:                   ${totalSeconds.toFixed(2)}s`,
    '',
  ].join('\n');
}

/** Ports whose Exec plays one scripted check time per call (the last repeats). */
function scripted(
  checkTimes: readonly number[],
  code = 0,
): { ports: Ports; calls: { args: readonly string[]; cwd: string }[] } {
  const calls: { args: readonly string[]; cwd: string }[] = [];
  const exec: Exec = {
    run: (_command, args, cwd): Promise<ExecResult> => {
      calls.push({ args, cwd });
      const seconds = checkTimes[Math.min(calls.length - 1, checkTimes.length - 1)] ?? 0;
      return Promise.resolve({ code, stdout: diagnostics(seconds), stderr: '' });
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}

const STABLE = [1.0, 1.01, 0.99, 1.0, 1.02];
const NOISY = [1.0, 2.0, 1.0, 2.0, 1.0];

describe('bench typecheck', () => {
  it('[bench-typecheck] the extendedDiagnostics block is read', () => {
    expect(parseExtendedDiagnostics(diagnostics(1.09, 1.71))).toEqual({
      files: 120,
      types: 17011,
      instantiations: 28812,
      memoryKb: 123456,
      checkTimeMs: 1090,
      totalTimeMs: 1710,
    });
  });

  it('[bench-typecheck] text without the block is an internal error', () => {
    let caught: unknown;
    try {
      parseExtendedDiagnostics('error TS2322: nothing to see\n');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BenchError);
    expect(caught instanceof BenchError && caught.code).toBe('typecheck/no-diagnostics');
    expect(caught instanceof BenchError && caught.exitCode).toBe(7);
  });

  it('[bench-typecheck] series statistics on fixed inputs', () => {
    const noisy = series([10, 12, 11, 13, 14], 'ms');
    expect(noisy.n).toBe(5);
    expect(noisy.median).toBe(12);
    expect(noisy.p95).toBe(14);
    expect(noisy.mad).toBe(1);
    expect(noisy.cv).toBeCloseTo(0.1179, 3);
    expect(noisy.noisy).toBe(true);
    expect(noisy.unit).toBe('ms');
    const flat = series([100, 100, 100, 100, 100], 'ms');
    expect([flat.mad, flat.cv, flat.noisy]).toEqual([0, 0, false]);
    expect(series([1, 2, 3, 4], 'ms').median).toBe(2.5);
    expect(() => series([], 'ms')).toThrow(RangeError);
  });

  it('[bench-typecheck] a stable series is measured once', async () => {
    const { ports, calls } = scripted(STABLE);
    const result = await measureTypecheck(SIDE, 5, ports);
    expect(calls).toHaveLength(5);
    expect(calls.every((call) => call.cwd === SIDE.path)).toBe(true);
    expect(calls[0]?.args).toContain('--extendedDiagnostics');
    expect(result.checkTime.n).toBe(5);
    expect(result.checkTime.median).toBe(1000);
    expect(result.checkTime.noisy).toBe(false);
    expect(result.types).toBe(17011);
    expect(result.instantiations).toBe(28812);
    expect(result.files).toBe(120);
    expect(result.memoryKb).toBe(123456);
  });

  it('[bench-typecheck] a noisy series is measured again twice and then marked noisy', async () => {
    const { ports, calls } = scripted([...NOISY, ...NOISY, ...NOISY]);
    const result = await measureTypecheck(SIDE, 5, ports);
    expect(calls).toHaveLength(15);
    expect(result.checkTime.noisy).toBe(true);
  });

  it('[bench-typecheck] a noisy round followed by a stable one ends without the noisy mark', async () => {
    const { ports, calls } = scripted([...NOISY, ...STABLE]);
    const result = await measureTypecheck(SIDE, 5, ports);
    expect(calls).toHaveLength(10);
    expect(result.checkTime.noisy).toBe(false);
  });

  it('[bench-typecheck] a failing tsc still yields timings plus the type-error flag', async () => {
    const failing = await measureTypecheck(SIDE, 5, scripted(STABLE, 2).ports);
    expect(failing.typeErrors).toBe(true);
    expect(failing.checkTime.median).toBe(1000);
    const clean = await measureTypecheck(SIDE, 5, scripted(STABLE, 0).ports);
    expect(clean.typeErrors).toBe(false);
  });
});
