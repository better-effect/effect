import { join } from 'node:path';
import type { Ports } from '../ports.ts';
import { assertionsUnchanged } from './tests-assertions.ts';
import type { AssertionChange, AssertionDiff } from './tests-assertions.ts';
import { compare, detectRunner, isRecord, readOutput, rootsOf } from './tests-read.ts';
import type { Observed, RunnerName, RunnerSpec, TestStatus } from './tests-read.ts';
import { BenchError } from './types.ts';
import type { Worktree } from './types.ts';

export { assertionsUnchanged };
export type { AssertionChange, AssertionDiff, RunnerName, TestStatus };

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

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** The `test` script of the side's package.json; an unreadable manifest or a missing script rejects with a usage `BenchError`. */
async function readTestScript(side: Worktree, ports: Ports): Promise<string> {
  const manifestPath = join(side.path, 'package.json');
  let script: unknown;
  try {
    const manifest: unknown = JSON.parse(await ports.fs.readText(manifestPath));
    const scripts = isRecord(manifest) ? manifest['scripts'] : undefined;
    script = isRecord(scripts) ? scripts['test'] : undefined;
  } catch (cause) {
    throw new BenchError(
      'package/unreadable',
      2,
      `cannot read ${manifestPath}: ${reasonOf(cause)}`,
    );
  }
  if (typeof script !== 'string') {
    throw new BenchError('script/missing', 2, `${manifestPath} has no \`test\` script`);
  }
  return script;
}

/** The runner the script names; an unknown runner rejects with a usage `BenchError`. */
function runnerOf(script: string): { spec: RunnerSpec; args: readonly string[] } {
  const detected = detectRunner(script);
  if (detected === undefined) {
    throw new BenchError(
      'runner/unknown',
      2,
      `the test script \`${script}\` does not name a known runner (rstest, vitest, jest, node --test, mocha)`,
    );
  }
  return detected;
}

/** Runs the suite once and reads its result; output that cannot be read rejects with a `BenchError` (exit 7). */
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
  try {
    return readOutput(spec.name, result.stdout, roots);
  } catch (cause) {
    throw new BenchError(
      'output/unreadable',
      7,
      `cannot read the ${spec.name} result (exit ${String(result.code)}): ${reasonOf(cause)}; ${result.stderr.trim().slice(0, 300)}`,
    );
  }
}

/** The tests of every run: a test with one status in all runs is a case (median duration), otherwise flaky. */
function mergeRuns(
  runner: RunnerName,
  runs: number,
  observations: readonly Map<string, Observed>[],
): TestRun {
  const everyId = new Set(observations.flatMap((observed) => [...observed.keys()]));
  const cases: TestCase[] = [];
  const flaky: string[] = [];
  for (const id of [...everyId].sort(compare)) {
    const seen = observations.map((observed) => observed.get(id));
    const first = seen[0];
    if (first === undefined || !seen.every((entry) => entry?.status === first.status)) {
      flaky.push(id);
      continue;
    }
    cases.push({
      id,
      status: first.status,
      durationMs: median(seen.map((entry) => entry?.durationMs ?? 0)),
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

/** Runs the project's own test script `runs` times in `side` and reads the machine-readable result; an unknown runner rejects with a `BenchError` (exit 2). */
export async function runTests(side: Worktree, runs: number, ports: Ports): Promise<TestRun> {
  const script = await readTestScript(side, ports);
  const detected = runnerOf(script);
  const roots = await rootsOf(side.path, ports);
  const observations: Map<string, Observed>[] = [];
  for (let round = 0; round < runs; round += 1) {
    observations.push(await runOnce(side, detected, roots, ports));
  }
  return mergeRuns(detected.spec.name, runs, observations);
}

/** The difference of one test id between the sides, when there is one. */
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

/** Compares the sides by test id and status, ignoring flaky ids of either side. */
export function compareTests(before: TestRun, after: TestRun): TestComparison {
  const flaky = [...new Set([...before.flaky, ...after.flaky])].sort(compare);
  const skip = new Set(flaky);
  const beforeById = new Map(before.cases.map((entry) => [entry.id, entry] as const));
  const afterById = new Map(after.cases.map((entry) => [entry.id, entry] as const));
  const differences: TestDifference[] = [];
  for (const id of [...new Set([...beforeById.keys(), ...afterById.keys()])].sort(compare)) {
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
