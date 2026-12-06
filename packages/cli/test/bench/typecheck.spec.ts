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
    expect(parseExtendedDiagnostics(diagnostics(1.09, 1.71))).toStrictEqual({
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
    expect([flat.mad, flat.cv, flat.noisy]).toStrictEqual([0, 0, false]);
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
