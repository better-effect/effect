import { series } from '../../src/bench/stats.ts';
import type { GateMiss, HarnessResult } from '../../src/harness.ts';

export function harnessResult(
  exitCode: 0 | 4,
  gateMisses: readonly GateMiss[] = [],
): HarnessResult {
  const run = {
    runner: 'rstest' as const,
    runs: 1,
    cases: [],
    flaky: [],
    total: 0,
    passed: 0,
    failed: 0,
  };
  const typecheck = {
    checkTime: series([1], 'ms'),
    totalTime: series([1], 'ms'),
    memoryKb: 1,
    types: 1,
    instantiations: 1,
    files: 1,
    typeErrors: false,
  };
  return {
    machine: {
      node: 'v24.0.0',
      v8: '1',
      platform: 'linux',
      arch: 'x64',
      cpuModel: 'fake',
      cpuCount: 1,
      totalMemoryBytes: 1,
      gitBefore: 'abc1234',
      gitAfter: 'abc1234',
    },
    tests: {
      before: run,
      after: run,
      comparison: {
        equal: exitCode !== 4,
        differences: [],
        flaky: [],
        exitCode: exitCode === 4 ? 4 : 0,
      },
    },
    entries: {},
    bundle: { before: {}, after: {} },
    typecheck: { before: typecheck, after: typecheck },
    runtime: { before: [], after: [] },
    gateMisses,
    exitCode,
  };
}
