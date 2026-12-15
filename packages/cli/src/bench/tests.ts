import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import { assertionsUnchanged } from './tests-assertions.ts';
import type { AssertionChange, AssertionDiff } from './tests-assertions.ts';
import { compare } from './tests-read.ts';
import type { RunnerName, TestStatus } from './tests-read.ts';
import type { Worktree } from './types.ts';

export { assertionsUnchanged };
export type { AssertionChange, AssertionDiff, RunnerName, TestStatus };

export interface TestCase {
  readonly id: string;
  readonly status: TestStatus;
  readonly duration: number;
}

export interface TestRun {
  readonly runner: RunnerName;
  readonly runs: number;
  readonly cases: readonly TestCase[];
  readonly flaky: readonly string[];
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
}

export interface TestDifference {
  readonly id: string;
  readonly kind: 'status' | 'missing' | 'added';
  readonly before?: TestStatus;
  readonly after?: TestStatus;
}

export interface TestComparison {
  readonly equal: boolean;
  readonly differences: readonly TestDifference[];
  readonly flaky: readonly string[];
  readonly exitCode: 0 | 4;
}

export const runTests: (side: Worktree, runs: number, ports: Ports) => Op<TestRun> = notImplemented;

function differenceOf(
  id: string,
  was: TestCase | undefined,
  now: TestCase | undefined,
): TestDifference | undefined {
  if (was !== undefined && now === undefined) return { id, kind: 'missing', before: was.status };
  if (was === undefined && now !== undefined) return { id, kind: 'added', after: now.status };
  if (was !== undefined && now !== undefined && was.status !== now.status) {
    return { id, kind: 'status', before: was.status, after: now.status };
  }
  return undefined;
}

export function compareTests(before: TestRun, after: TestRun): TestComparison {
  const flaky = [...new Set([...before.flaky, ...after.flaky])].toSorted(compare);
  const skip = new Set(flaky);
  const beforeById = new Map(before.cases.map((entry) => [entry.id, entry] as const));
  const afterById = new Map(after.cases.map((entry) => [entry.id, entry] as const));
  const differences: TestDifference[] = [];
  for (const id of [...new Set([...beforeById.keys(), ...afterById.keys()])].toSorted(compare)) {
    if (skip.has(id)) continue;
    const difference = differenceOf(id, beforeById.get(id), afterById.get(id));
    if (difference !== undefined) differences.push(difference);
  }
  return {
    equal: differences.length === 0,
    differences,
    flaky,
    exitCode: differences.length === 0 ? 0 : 4,
  };
}
