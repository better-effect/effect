import { NamedError, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import { series } from './stats.ts';
import type { Series } from './stats.ts';
import type { Worktree } from './types.ts';
import { isNumber, propertyOf } from '@better-effect/kernel/guards';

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
  readonly latency: number;
}

export const RUNTIME_DEFAULTS: RuntimeOptions = Object.freeze({
  rounds: 5,
  invocations: 1000,
  warmup: 100,
  concurrency: 32,
  loopIterations: 10_000,
  coldStartRuns: 30,
  memory: true,
  latency: 5,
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

class ColdStartError extends NamedError('ColdStartError')<{ readonly message: string }> {}

export const measureRuntime: (
  side: Worktree,
  entry: RuntimeEntry,
  fixtures: readonly RuntimeFixture[],
  ports: Ports,
  options?: RuntimeOptions,
) => Op<RuntimeSeries> = notImplemented;

const COLD_START_PROGRAM = `const { pathToFileURL } = await import('node:url');
const [file, json] = process.argv.slice(1);
const loaded = await import(pathToFileURL(file).href);
await loaded.handler(JSON.parse(json), {});
console.log(JSON.stringify({ coldStart: performance.now() }));`;

export async function coldStart(
  entry: RuntimeEntry,
  value: unknown,
  runs: number,
  ports: Ports,
): Promise<Series> {
  const times: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const result = await ports.exec.run(
      process.execPath,
      ['--input-type=module', '-e', COLD_START_PROGRAM, entry.file, JSON.stringify(value ?? null)],
      process.cwd(),
    );
    if (result.code !== 0) {
      panic(
        new ColdStartError({
          message: `cold start of \`${entry.name}\` failed (exit ${String(result.code)}): ${result.stderr.trim()}`,
        }),
      );
    }
    const last = result.stdout.trim().split('\n').pop() ?? '';
    const parsed: unknown = JSON.parse(last);
    const started = propertyOf(parsed, 'coldStart', isNumber);
    if (started === undefined) {
      panic(
        new ColdStartError({
          message: `cold start of \`${entry.name}\` printed no coldStart: ${last}`,
        }),
      );
    }
    times.push(started);
  }
  return series(times, 'ms');
}
