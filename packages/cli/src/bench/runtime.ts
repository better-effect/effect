import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NamedError } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { refuse } from '../airlocks/refuse.ts';
import type { Clock, Ports } from '../ports.ts';
import { runInvocations } from './driver.ts';
import { startFakeUpstreams } from './fakes-http.ts';
import { series } from './stats.ts';
import type { Series } from './stats.ts';
import { runTests } from './tests.ts';
import type { Worktree } from './types.ts';

export interface RuntimeEntry {
  readonly name: string;
  readonly file: string;
}

export interface RuntimeFixture {
  readonly name: string;
  readonly event: unknown;
}

export interface RuntimeOptions {
  readonly rounds: number;
  readonly invocations: number;
  readonly warmup: number;
  readonly concurrency: number;
  readonly loopIterations: number;
  readonly coldStartRuns: number;
  readonly memory: boolean;
  readonly latencyMs: number;
}

export const RUNTIME_DEFAULTS: RuntimeOptions = Object.freeze({
  rounds: 5,
  invocations: 1000,
  warmup: 100,
  concurrency: 32,
  loopIterations: 10_000,
  coldStartRuns: 30,
  memory: true,
  latencyMs: 5,
});

export interface RuntimeSeries {
  readonly entry: string;
  readonly proxy: boolean;
  readonly failure?: string;
  readonly io?: { readonly throughput: Series; readonly p50: Series; readonly p99: Series };
  readonly loop?: Series;
  readonly coldStart?: Series;
  readonly memory?: { readonly heapAfterGc: Series; readonly peakRss: number };
}

export const UPSTREAM_ENV = 'BE_BENCH_UPSTREAM_URL';

const preciseClock: Clock = Object.freeze({ nowMs: () => performance.now() });

class HandlerMissingError extends NamedError('HandlerMissingError')<{
  readonly message: string;
}> {}

class ColdStartError extends NamedError('ColdStartError')<{ readonly message: string }> {}

type Handler = (event: unknown, context: unknown) => Promise<unknown>;

const isFunction = (value: unknown): value is (...args: readonly unknown[]) => unknown =>
  typeof value === 'function';

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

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
    return refuse(
      new HandlerMissingError({
        message: `entry \`${entry.name}\` exports no \`handler\` function`,
      }),
    );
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
  const invoke = async (): Promise<unknown> => {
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
      const sorted = [...io.latenciesMs].toSorted((a, b) => a - b);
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

export async function measureRuntime(
  side: Worktree,
  entry: RuntimeEntry,
  fixtures: readonly RuntimeFixture[],
  ports: Ports,
  options: RuntimeOptions = RUNTIME_DEFAULTS,
): Promise<RuntimeSeries> {
  const measured = await attempt(async (): Promise<RuntimeSeries> => {
    if (fixtures.length === 0) {
      await runTests(side, options.rounds, ports);
      return { entry: entry.name, proxy: true };
    }
    return await measureLive(side, entry, fixtures, ports, options);
  });
  return measured.ok
    ? measured.value
    : { entry: entry.name, proxy: fixtures.length === 0, failure: messageOf(measured.error) };
}

const COLD_START_PROGRAM = `const { pathToFileURL } = await import('node:url');
const [file, json] = process.argv.slice(1);
const loaded = await import(pathToFileURL(file).href);
await loaded.handler(JSON.parse(json), {});
console.log(JSON.stringify({ coldStartMs: performance.now() }));`;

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
      refuse(
        new ColdStartError({
          message: `cold start of \`${entry.name}\` failed (exit ${String(result.code)}): ${result.stderr.trim()}`,
        }),
      );
    }
    const last = result.stdout.trim().split('\n').pop() ?? '';
    const parsed: unknown = JSON.parse(last);
    const value: unknown =
      typeof parsed === 'object' && parsed !== null
        ? Reflect.get(parsed, 'coldStartMs')
        : undefined;
    if (typeof value !== 'number') {
      refuse(
        new ColdStartError({
          message: `cold start of \`${entry.name}\` printed no coldStartMs: ${last}`,
        }),
      );
    }
    times.push(value);
  }
  return series(times, 'ms');
}
