/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from '../ports.ts';
import type { Worktree } from './types.ts';

/** Runners the harness knows how to start and read. */
export type RunnerName = 'rstest' | 'vitest' | 'jest' | 'node-test' | 'mocha';

/** Status of one test in one run. */
export type TestStatus = 'passed' | 'failed' | 'skipped';

/** One test of a run. */
export interface TestCase {
  /** Stable id: file and full test name. */
  readonly id: string;
  readonly status: TestStatus;
  /** Median duration over the runs, in milliseconds. */
  readonly durationMs: number;
}

/** The runs of one side. */
export interface TestRun {
  readonly runner: RunnerName;
  /** How many times the suite ran. */
  readonly runs: number;
  /** Tests whose status was the same in every run, sorted by id. */
  readonly cases: readonly TestCase[];
  /** Ids of tests whose status changed between runs; excluded from `cases`. */
  readonly flaky: readonly string[];
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
}

/** One difference between two sides. */
export interface TestDifference {
  readonly id: string;
  readonly kind: 'status' | 'missing' | 'added';
  readonly before?: TestStatus;
  readonly after?: TestStatus;
}

/** Result of comparing two sides. */
export interface TestComparison {
  readonly equal: boolean;
  readonly differences: readonly TestDifference[];
  /** Flaky ids of both sides (excluded from the comparison), sorted and unique. */
  readonly flaky: readonly string[];
  /** 0 equal, 4 differences. */
  readonly exitCode: 0 | 4;
}

/** One assertion text that differs between the sides. */
export interface AssertionChange {
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

/** Result of the assertion check. */
export interface AssertionDiff {
  /** True when every assertion is the same or differs only where an Effect call was. */
  readonly unchanged: boolean;
  /** Changes that weaken or alter an assertion (a matcher, an argument, a removed or added assertion). */
  readonly changed: readonly AssertionChange[];
  /** Changes confined to sub-expressions that were Effect API calls; listed, not failed. */
  readonly allowed: readonly AssertionChange[];
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Runs the project's own test script `runs` times in `side` and reads the machine-readable result; an unknown runner rejects with a `BenchError` (exit 2). */
export function runTests(_side: Worktree, _runs: number, _ports: Ports): Promise<TestRun> {
  return notImplemented();
}

/** Compares the sides by test id and status, ignoring flaky ids of either side. */
export function compareTests(_before: TestRun, _after: TestRun): TestComparison {
  return notImplemented();
}

/** Compares every `expect(...)` and `assert...(...)` call text of the test files (path to text) of both sides. */
export function assertionsUnchanged(
  _beforeFiles: Readonly<Record<string, string>>,
  _afterFiles: Readonly<Record<string, string>>,
): AssertionDiff {
  return notImplemented();
}
