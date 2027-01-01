import { dirname, join } from 'node:path';
import { causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import {
  errorMessage,
  isArray,
  isNumber,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import type { Ports } from '../ports.ts';
import { executablePath } from '../process-info.ts';
import { searchBenches } from './search-benches.ts';
import type { BenchSearch } from './search-benches.ts';
import { MAX_RERUNS, series } from './stats.ts';
import type { Series } from './stats.ts';
import type { Worktree } from './types.ts';

export type BenchSide = 'before' | 'after';

export interface BenchTask {
  readonly id: string;
  readonly series: Series;
}

export interface BenchComparison {
  readonly id: string;
  readonly before?: BenchTask;
  readonly after?: BenchTask;
  readonly ratio?: number;
}

export interface BenchFailure {
  readonly path: string;
  readonly side: BenchSide;
  readonly reason: string;
}

export interface ProjectBenches {
  readonly comparisons: readonly BenchComparison[];
  readonly failures: readonly BenchFailure[];
}

export const BENCH_ROUNDS = 5;

const RESULT_PREFIX = 'better-effect-bench:';
const REASON_LIMIT = 300;
const ERROR_LINE = Object.freeze(/^(?:[A-Z][A-Za-z]*)?Error\b/);
const NO_ERROR_OUTPUT =
  'the process gave no error output: it was stopped, or it printed more than 1 MiB';

const CHILD_PROGRAM = `const { writeSync } = await import('node:fs');
const { createRequire } = await import('node:module');
const { EOL } = await import('node:os');
const { pathToFileURL } = await import('node:url');
const [file, root] = process.argv.slice(1);
const prototypes = new Set();
const errors = [];
for (const load of [() => import('tinybench'), () => createRequire(file)('tinybench')]) {
  try {
    const { Bench } = await load();
    if (Bench !== undefined) prototypes.add(Bench.prototype);
  } catch (error) {
    errors.push(error);
  }
}
if (prototypes.size === 0) throw errors[0] ?? new Error('tinybench exports no Bench');
const seen = new Set();
for (const prototype of prototypes) {
  for (const name of ['run', 'runSync']) {
    const original = prototype[name];
    if (typeof original !== 'function') continue;
    prototype[name] = function (...args) {
      seen.add(this);
      return Reflect.apply(original, this, args);
    };
  }
}
process.on('exit', () => {
  const tasks = [...seen].flatMap((bench) => [...bench.tasks]);
  const rows = tasks.map(({ name, result }) => ({
    name,
    latency: result?.latency?.mean ?? result?.mean,
  }));
  writeSync(1, EOL + '${RESULT_PREFIX}' + JSON.stringify(rows) + EOL);
});
process.chdir(root);
await import(pathToFileURL(file).href);`;

interface Row {
  readonly name: string;
  readonly latency: number;
}

interface TaskIdentity {
  readonly name: string;
  readonly occurrence: number;
}

interface KeyedRow extends TaskIdentity {
  readonly key: string;
  readonly latency: number;
}

interface TaskSamples extends TaskIdentity {
  readonly values: readonly number[];
}

type ChildOutcome = { readonly rows: readonly KeyedRow[] } | { readonly reason: string };

type Samples = ReadonlyMap<string, TaskSamples>;

interface SideRoot {
  readonly side: BenchSide;
  readonly root: string;
}

interface SearchedSide extends SideRoot {
  readonly search: BenchSearch;
}

interface Rounds {
  readonly measured: ReadonlyMap<BenchSide, Samples>;
  readonly failed: ReadonlyMap<BenchSide, string>;
}

const oneLine = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();

const reasonText = (text: string): string => oneLine(text).slice(0, REASON_LIMIT);

function errorText(thrown: unknown): string {
  const text = settleSync(() => {
    const message: unknown = errorMessage(thrown);
    return isString(message) ? reasonText(message) : '';
  });
  return text.kind === 'ok' && text.value !== '' ? text.value : 'the error has no text form';
}

function exitText(code: number, stderr: string): string {
  const named = stderr.split('\n').find((line) => ERROR_LINE.test(line));
  const detail = oneLine(named ?? stderr);
  return reasonText(`exit ${String(code)}: ${detail === '' ? NO_ERROR_OUTPUT : detail}`);
}

function rowOf(value: unknown): Row | undefined {
  const name = propertyOf(value, 'name', isString);
  const latency = propertyOf(value, 'latency', isNumber);
  return name === undefined || latency === undefined ? undefined : { name, latency };
}

function keyedRows(rows: readonly Row[]): readonly KeyedRow[] {
  const counts = new Map<string, number>();
  return rows.map(({ name, latency }) => {
    const occurrence = (counts.get(name) ?? 0) + 1;
    counts.set(name, occurrence);
    const key = JSON.stringify([name, occurrence]);
    return { key, name, occurrence, latency };
  });
}

function outcomeOf(stdout: string): ChildOutcome {
  const line = stdout.split(/\r?\n/).findLast((candidate) => candidate.startsWith(RESULT_PREFIX));
  if (line === undefined) return { reason: 'the process printed no result' };
  const parsed = settleSync((): unknown => JSON.parse(line.slice(RESULT_PREFIX.length)));
  if (parsed.kind !== 'ok' || !isArray(parsed.value)) {
    return { reason: 'the result of the process is no list of tasks' };
  }
  if (parsed.value.length === 0) return { reason: 'no tinybench task ran' };
  const rows: Row[] = [];
  for (const item of parsed.value) {
    const row = rowOf(item);
    if (row === undefined) return { reason: 'a task has no name or no latency' };
    rows.push(row);
  }
  return { rows: keyedRows(rows) };
}

const runOnce = (root: string, file: string, ports: Ports): Op<ChildOutcome> =>
  op('runOnce')(async (ctx): Promise<ChildOutcome> => {
    const path = join(root, file);
    const child = await ctx.use(
      settle(
        op('runBenchProcess')(async (inner) => {
          const result = await ports.exec.run(
            executablePath(),
            ['--input-type=module', '-e', CHILD_PROGRAM, path, root],
            dirname(path),
            { signal: inner.signal },
          );
          return { code: result.code, stdout: result.stdout, stderr: result.stderr };
        }),
      ),
    );
    if (child.kind === 'aborted') return panic(child.reason);
    if (child.kind !== 'ok') return { reason: errorText(causeOf(child)) };
    const { code, stdout, stderr } = child.value;
    return code === 0 ? outcomeOf(stdout) : { reason: exitText(code, stderr) };
  });

const CHANGED_TASKS = 'the tasks changed between runs';

function hasSameTasks(samples: Samples, keys: readonly string[]): boolean {
  return samples.size === keys.length && keys.every((key) => samples.has(key));
}

function withRows(samples: Samples | undefined, rows: readonly KeyedRow[]): Samples {
  return new Map(
    rows.map(({ key, name, occurrence, latency }) => {
      const values = [...(samples?.get(key)?.values ?? []), latency];
      return [key, { name, occurrence, values }];
    }),
  );
}

const runRounds = (file: string, sides: readonly SideRoot[], ports: Ports): Op<Rounds> =>
  op('runRounds')(async (ctx): Promise<Rounds> => {
    const measured = new Map<BenchSide, Samples>();
    const failed = new Map<BenchSide, string>();
    for (let round = 0; round < BENCH_ROUNDS; round += 1) {
      for (const { side, root } of sides) {
        if (failed.has(side)) continue;
        const outcome = await ctx.use(runOnce(root, file, ports));
        if ('reason' in outcome) {
          failed.set(side, outcome.reason);
          measured.delete(side);
          continue;
        }
        const samples = measured.get(side);
        const keys = outcome.rows.map(({ key }) => key);
        if (samples !== undefined && !hasSameTasks(samples, keys)) {
          failed.set(side, CHANGED_TASKS);
          measured.delete(side);
          continue;
        }
        measured.set(side, withRows(samples, outcome.rows));
      }
    }
    return { measured, failed };
  });

function isNoisy(measured: ReadonlyMap<BenchSide, Samples>): boolean {
  return [...measured.values()].some((samples) =>
    [...samples.values()].some(({ values }) => series(values, 'ms').noisy),
  );
}

function taskOf(id: string, values: readonly number[] | undefined): BenchTask | undefined {
  return values === undefined ? undefined : { id, series: series(values, 'ms') };
}

function comparisonOf(
  id: string,
  before: BenchTask | undefined,
  after: BenchTask | undefined,
): BenchComparison {
  const base = before?.series.median ?? 0;
  return {
    id,
    ...(before === undefined ? {} : { before }),
    ...(after === undefined ? {} : { after }),
    ...(after === undefined || base === 0 ? {} : { ratio: after.series.median / base }),
  };
}

function displayNames(tasks: ReadonlyMap<string, TaskIdentity>): ReadonlyMap<string, string> {
  const taken = new Set<string>();
  const unsuffixed = new Map<string, string>();
  const isAltered = ({ name }: TaskIdentity): number => Number(name !== oneLine(name));
  const firsts = [...tasks]
    .filter(([, task]) => task.occurrence === 1)
    .toSorted(([, left], [, right]) => isAltered(left) - isAltered(right));
  for (const [key, { name }] of firsts) {
    const line = oneLine(name);
    if (taken.has(line)) continue;
    taken.add(line);
    unsuffixed.set(key, line);
  }
  return new Map(
    [...tasks].map(([key, { name }]) => {
      const own = unsuffixed.get(key);
      if (own !== undefined) return [key, own];
      const line = oneLine(name);
      let suffix = 2;
      while (taken.has(`${line} (${String(suffix)})`)) suffix += 1;
      const shown = `${line} (${String(suffix)})`;
      taken.add(shown);
      return [key, shown];
    }),
  );
}

function comparisonsOf(
  file: string,
  measured: ReadonlyMap<BenchSide, Samples>,
): readonly BenchComparison[] {
  const before = measured.get('before');
  const after = measured.get('after');
  const names = displayNames(new Map([...(before ?? []), ...(after ?? [])]));
  return [...names].map(([key, name]) => {
    const id = `${file} > ${name}`;
    return comparisonOf(
      id,
      taskOf(id, before?.get(key)?.values),
      taskOf(id, after?.get(key)?.values),
    );
  });
}

const measureFile = (file: string, sides: readonly SideRoot[], ports: Ports): Op<ProjectBenches> =>
  op('measureFile')(async (ctx): Promise<ProjectBenches> => {
    const first = await ctx.use(runRounds(file, sides, ports));
    const kept = new Map(first.measured);
    const again = sides.filter(({ side }) => kept.has(side));
    for (let rerun = 0; rerun < MAX_RERUNS && isNoisy(kept); rerun += 1) {
      const next = await ctx.use(runRounds(file, again, ports));
      for (const [side, samples] of next.measured) {
        const keys = [...samples.keys()];
        const earlier = kept.get(side);
        if (earlier !== undefined && hasSameTasks(earlier, keys)) kept.set(side, samples);
      }
    }
    return {
      comparisons: comparisonsOf(file, kept),
      failures: [...first.failed].map(([side, reason]) => ({ path: file, side, reason })),
    };
  });

function unreadFailures({ side, search }: SearchedSide): readonly BenchFailure[] {
  return search.unread.map(({ path, problem, cause }) => ({
    path,
    side,
    reason: reasonText(`${problem}: ${errorText(cause)}`),
  }));
}

const measureFiles = (sides: readonly SearchedSide[], ports: Ports): Op<ProjectBenches> =>
  op('measureFiles')(async (ctx): Promise<ProjectBenches> => {
    const comparisons: BenchComparison[] = [];
    const failures: BenchFailure[] = sides.flatMap(unreadFailures);
    const files = [...new Set(sides.flatMap(({ search }) => search.files))].toSorted();
    for (const file of files) {
      const present = sides.filter(({ search }) => search.files.includes(file));
      const measured = await ctx.use(measureFile(file, present, ports));
      comparisons.push(...measured.comparisons);
      failures.push(...measured.failures);
    }
    return { comparisons, failures };
  });

export const measureProjectBenches = (
  before: Worktree,
  after: Worktree,
  ports: Ports,
): Op<ProjectBenches | undefined> =>
  op('measureProjectBenches')(async (ctx): Promise<ProjectBenches | undefined> => {
    const beforeRoot = before.path;
    const afterRoot = after.path;
    const sides: readonly SearchedSide[] = [
      {
        side: 'before',
        root: beforeRoot,
        search: await ctx.use(searchBenches(beforeRoot, ports)),
      },
      { side: 'after', root: afterRoot, search: await ctx.use(searchBenches(afterRoot, ports)) },
    ];
    const nothing = sides.every(
      ({ search }) => search.files.length === 0 && search.unread.length === 0,
    );
    return nothing ? undefined : ctx.use(measureFiles(sides, ports));
  });
