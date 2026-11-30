import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Clock, Ports } from '../ports.ts';
import { runInvocations } from './driver.ts';
import { startFakeUpstreams } from './fakes-http.ts';
import { series } from './stats.ts';
import type { Series } from './stats.ts';
import { runTests } from './tests.ts';
import type { Worktree } from './types.ts';

/** A built entry of a worktree: its name and the module file (absolute, or relative to the worktree) that exports `handler(event, context)`. */
export interface RuntimeEntry {
  readonly name: string;
  readonly file: string;
}

/** An input event found in the project's tests (for example a Lambda ALB event). */
export interface RuntimeFixture {
  readonly name: string;
  readonly event: unknown;
}

/** Sizes of the runtime measurements (migration-automatic section 7.1). */
export interface RuntimeOptions {
  /** Rounds per measurement (HM-03, HM-04). */
  readonly rounds: number;
  /** Measured invocations per I/O round (HM-03). */
  readonly invocations: number;
  readonly warmup: number;
  readonly concurrency: number;
  /** Sequential invocations per tight-loop round (HM-04). */
  readonly loopIterations: number;
  /** Fresh-process runs for the cold start (HM-07); 0 skips it. */
  readonly coldStartRuns: number;
  /** Measure memory under `--expose-gc` (HM-05). */
  readonly memory: boolean;
  /** Latency of the fake upstreams. */
  readonly latencyMs: number;
}

/** The harness defaults: 5 rounds, 1,000 invocations after 100 warm-up at concurrency 32, 10,000 loop iterations, 30 cold starts, 5 ms. */
export const RUNTIME_DEFAULTS: RuntimeOptions = {
  rounds: 5,
  invocations: 1000,
  warmup: 100,
  concurrency: 32,
  loopIterations: 10_000,
  coldStartRuns: 30,
  memory: true,
  latencyMs: 5,
};

/** What was measured for one entry. */
export interface RuntimeSeries {
  readonly entry: string;
  /** True when no fixture was found and per-test durations stand in as the workload. */
  readonly proxy: boolean;
  /** Set when the entry threw; the other fields are then absent. */
  readonly failure?: string;
  readonly io?: { readonly throughput: Series; readonly p50: Series; readonly p99: Series };
  readonly loop?: Series;
  readonly coldStart?: Series;
  readonly memory?: { readonly heapAfterGc: Series; readonly peakRss: number };
}

/** Environment variable that tells an entry where the fake upstreams listen. */
export const UPSTREAM_ENV = 'BE_BENCH_UPSTREAM_URL';

/** Sub-millisecond clock for latencies (the `Clock` port has millisecond resolution). */
const preciseClock: Clock = { nowMs: () => performance.now() };

type Handler = (event: unknown, context: unknown) => Promise<unknown>;

const isFunction = (value: unknown): value is (...args: readonly unknown[]) => unknown =>
  typeof value === 'function';

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Nearest-rank percentile of an ascending list. */
function percentile(sorted: readonly number[], fraction: number): number {
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return sorted[rank - 1] ?? 0;
}

async function loadHandler(entry: RuntimeEntry, side: Worktree): Promise<Handler> {
  const file = isAbsolute(entry.file) ? entry.file : join(side.path, entry.file);
  const loaded: unknown = await import(`${pathToFileURL(file).href}?bench=${String(Date.now())}`);
  const handler: unknown =
    typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, 'handler') : undefined;
  if (!isFunction(handler)) {
    throw new Error(`entry \`${entry.name}\` exports no \`handler\` function`);
  }
  return async (event, context) => await handler(event, context);
}

function contextFor(entry: RuntimeEntry): unknown {
  return {
    functionName: entry.name,
    awsRequestId: 'be-bench',
    getRemainingTimeInMillis: () => 30_000,
  };
}

/** Heap in use, after a forced collection when the process runs with `--expose-gc`. */
function heapAfterGc(): number {
  const gc: unknown = Reflect.get(globalThis, 'gc');
  if (isFunction(gc)) gc();
  return process.memoryUsage().heapUsed;
}

async function measureLive(
  side: Worktree,
  entry: RuntimeEntry,
  fixtures: readonly RuntimeFixture[],
  ports: Ports,
  options: RuntimeOptions,
): Promise<RuntimeSeries> {
  const handler = await loadHandler(entry, side);
  const context = contextFor(entry);
  const events = fixtures.map((fixture) => fixture.event);
  let turn = 0;
  const invoke = (): Promise<unknown> => {
    const event = events[turn % events.length];
    turn += 1;
    return handler(event, context);
  };
  await invoke();
  const upstream = await startFakeUpstreams(options.latencyMs);
  const previous = process.env[UPSTREAM_ENV];
  process.env[UPSTREAM_ENV] = upstream.url;
  try {
    const throughput: number[] = [];
    const p50: number[] = [];
    const p99: number[] = [];
    const loop: number[] = [];
    const heaps: number[] = [];
    for (let round = 0; round < options.rounds; round += 1) {
      const io = await runInvocations(
        invoke,
        events[0],
        { total: options.invocations, warmup: options.warmup, concurrency: options.concurrency },
        preciseClock,
      );
      const sorted = [...io.latenciesMs].sort((a, b) => a - b);
      throughput.push(io.elapsedMs === 0 ? 0 : (io.completed / io.elapsedMs) * 1000);
      p50.push(percentile(sorted, 0.5));
      p99.push(percentile(sorted, 0.99));
      if (options.memory) heaps.push(heapAfterGc());
      const tight = await runInvocations(
        invoke,
        events[0],
        { total: options.loopIterations, warmup: 0, concurrency: 1 },
        preciseClock,
      );
      loop.push((tight.elapsedMs * 1000) / Math.max(1, options.loopIterations));
    }
    const cold =
      options.coldStartRuns > 0
        ? await coldStart(
            { ...entry, file: isAbsolute(entry.file) ? entry.file : join(side.path, entry.file) },
            events[0],
            options.coldStartRuns,
            ports,
          )
        : undefined;
    return {
      entry: entry.name,
      proxy: false,
      io: {
        throughput: series(throughput, 'inv/s'),
        p50: series(p50, 'ms'),
        p99: series(p99, 'ms'),
      },
      loop: series(loop, 'µs/op'),
      ...(cold === undefined ? {} : { coldStart: cold }),
      ...(options.memory
        ? {
            memory: {
              heapAfterGc: series(heaps, 'bytes'),
              peakRss: process.resourceUsage().maxRSS * 1024,
            },
          }
        : {}),
    };
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, UPSTREAM_ENV);
    else process.env[UPSTREAM_ENV] = previous;
    await upstream[Symbol.asyncDispose]();
  }
}

/** Measures one entry: I/O throughput and latency, tight loop, memory and cold start; with no fixtures the test suite is the (proxy) workload; an entry that throws gives a `failure` instead of rejecting. */
export async function measureRuntime(
  side: Worktree,
  entry: RuntimeEntry,
  fixtures: readonly RuntimeFixture[],
  ports: Ports,
  options: RuntimeOptions = RUNTIME_DEFAULTS,
): Promise<RuntimeSeries> {
  try {
    if (fixtures.length === 0) {
      await runTests(side, options.rounds, ports);
      return { entry: entry.name, proxy: true };
    }
    return await measureLive(side, entry, fixtures, ports, options);
  } catch (cause) {
    return { entry: entry.name, proxy: fixtures.length === 0, failure: messageOf(cause) };
  }
}

/** Child program of a cold start: import the entry, call it once, print the time since the process began. */
const COLD_START_PROGRAM = [
  "const { pathToFileURL } = await import('node:url');",
  'const [file, json] = process.argv.slice(1);',
  'const loaded = await import(pathToFileURL(file).href);',
  'await loaded.handler(JSON.parse(json), {});',
  'console.log(JSON.stringify({ coldStartMs: performance.now() }));',
].join('\n');

/** Starts a fresh process per run that imports the entry and calls it once with `event`; the child prints `{"coldStartMs": <number>}`; a failing child rejects with its stderr. */
export async function coldStart(
  entry: RuntimeEntry,
  event: unknown,
  runs: number,
  ports: Ports,
): Promise<Series> {
  const times: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const result = await ports.exec.run(
      process.execPath,
      ['--input-type=module', '-e', COLD_START_PROGRAM, entry.file, JSON.stringify(event ?? null)],
      process.cwd(),
    );
    if (result.code !== 0) {
      throw new Error(
        `cold start of \`${entry.name}\` failed (exit ${String(result.code)}): ${result.stderr.trim()}`,
      );
    }
    const last = result.stdout.trim().split('\n').pop() ?? '';
    const parsed: unknown = JSON.parse(last);
    const value: unknown =
      typeof parsed === 'object' && parsed !== null
        ? Reflect.get(parsed, 'coldStartMs')
        : undefined;
    if (typeof value !== 'number') {
      throw new Error(`cold start of \`${entry.name}\` printed no coldStartMs: ${last}`);
    }
    times.push(value);
  }
  return series(times, 'ms');
}
