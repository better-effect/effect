import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import type { Ports } from '../ports.ts';
import { assertionsUnchanged } from './tests-assertions.ts';
import type { AssertionChange, AssertionDiff } from './tests-assertions.ts';
import { compare, detectRunner, readOutput, rootsOf } from './tests-read.ts';
import type { Observed, RunnerName, RunnerSpec, TestStatus } from './tests-read.ts';
import { BenchError } from './types.ts';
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

function median(values: readonly number[]): number {
  const sorted = [...values].toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const readTestScript = (side: Worktree, ports: Ports): Op<string> =>
  op('readTestScript')(async (ctx): Promise<string> => {
    const manifestPath = join(side.path, 'package.json');
    const manifest = await ctx.use(
      settle(
        op('parseTestManifest')(async (): Promise<unknown> =>
          JSON.parse(await ports.fs.readText(manifestPath)),
        ),
      ),
    );
    if (manifest.kind === 'aborted') return panic(manifest.reason);
    if (manifest.kind !== 'ok') {
      const message = `cannot read ${manifestPath}: ${errorMessage(causeOf(manifest))}`;
      return panic(new BenchError('package/unreadable', 2, message));
    }
    const scripts = isRecord(manifest.value) ? manifest.value['scripts'] : undefined;
    const script = isRecord(scripts) ? scripts['test'] : undefined;
    if (typeof script !== 'string') {
      return panic(new BenchError('script/missing', 2, `${manifestPath} has no \`test\` script`));
    }
    return script;
  });

function runnerOf(script: string): { spec: RunnerSpec; args: readonly string[] } {
  const detected = detectRunner(script);
  if (detected === undefined) {
    return panic(
      new BenchError(
        'runner/unknown',
        2,
        `the test script \`${script}\` does not name a known runner (rstest, vitest, jest, node --test, mocha)`,
      ),
    );
  }
  return detected;
}

async function runOnce(
  side: Worktree,
  detected: { spec: RunnerSpec; args: readonly string[] },
  roots: readonly string[],
  ports: Ports,
): Promise<Map<string, Observed>> {
  const { spec, args } = detected;
  const result = await ports.exec.run(
    spec.command,
    [...spec.prefix, ...args, ...spec.flags],
    side.path,
  );
  const observed = settleSync(() => readOutput(spec.name, result.stdout, roots));
  if (observed.kind !== 'ok') {
    return panic(
      new BenchError(
        'output/unreadable',
        7,
        `cannot read the ${spec.name} result (exit ${String(result.code)}): ${errorMessage(causeOf(observed))}; ${result.stderr.trim().slice(0, 300)}`,
      ),
    );
  }
  return observed.value;
}

function mergeRuns(
  runner: RunnerName,
  runs: number,
  observations: readonly Map<string, Observed>[],
): TestRun {
  const everyId = new Set(observations.flatMap((observed) => [...observed.keys()]));
  const cases: TestCase[] = [];
  const flaky: string[] = [];
  for (const id of [...everyId].toSorted(compare)) {
    const seen = observations.map((observed) => observed.get(id));
    const first = seen[0];
    if (first === undefined || !seen.every((entry) => entry?.status === first.status)) {
      flaky.push(id);
      continue;
    }
    cases.push({
      id,
      status: first.status,
      duration: median(seen.map((entry) => entry?.duration ?? 0)),
    });
  }
  return {
    runner,
    runs,
    cases,
    flaky,
    total: cases.length,
    passed: cases.filter((entry) => entry.status === 'passed').length,
    failed: cases.filter((entry) => entry.status === 'failed').length,
  };
}

export const runTests = (side: Worktree, runs: number, ports: Ports): Op<TestRun> =>
  op('runTests')(async (ctx): Promise<TestRun> => {
    const script = await ctx.use(readTestScript(side, ports));
    const detected = runnerOf(script);
    const roots = await ctx.use(rootsOf(side.path, ports));
    const observations: Map<string, Observed>[] = [];
    for (let round = 0; round < runs; round += 1) {
      observations.push(await runOnce(side, detected, roots, ports));
    }
    return mergeRuns(detected.spec.name, runs, observations);
  });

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
