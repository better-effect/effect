import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { refuse } from '../src/airlocks/refuse.ts';
import { readEntries } from '../src/bench/bundle.ts';
import { runInvocations } from '../src/bench/driver.ts';
import type { Invoke } from '../src/bench/driver.ts';
import { startFakeUpstreams } from '../src/bench/fakes-http.ts';
import { coldStart, measureRuntime } from '../src/bench/runtime.ts';
import type { RuntimeEntry, RuntimeOptions } from '../src/bench/runtime.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import { runBenchCommand } from '../src/bench-command.ts';
import { ExitCode } from '../src/exit-codes.ts';
import type { Clock, Io } from '../src/ports.ts';
import type { ExecCall } from './support/fake-ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const REPO = '/repo';
const ENTRY_ARGS: readonly string[] = ['--entry', 'src/app.ts'];
const ENTRY_FILES: Readonly<Record<string, string>> = { [`${REPO}/src/app.ts`]: '' };
const COLD_ENTRY: RuntimeEntry = { name: 'lambda', file: '/w/dist/lambda.mjs' };
const SMALL: RuntimeOptions = {
  rounds: 1,
  invocations: 5,
  warmup: 1,
  concurrency: 2,
  loopIterations: 5,
  coldStartRuns: 0,
  memory: false,
  latencyMs: 1,
};
const ZERO_CLOCK: Clock = { nowMs: () => 0 };

const isRemove = (call: ExecCall): boolean =>
  call.args.includes('worktree') && call.args.includes('remove');
const isAdd = (call: ExecCall): boolean =>
  call.args.includes('worktree') && call.args.includes('add');
const isBuild = (call: ExecCall): boolean => call.args.includes('build');

interface Harness {
  readonly io: Io;
  readonly out: string[];
  readonly err: string[];
  readonly execCalls: readonly ExecCall[];
}

function benchIo(
  exec: (call: ExecCall) => { code: number; stdout: string; stderr: string },
  headSha: () => Promise<string>,
): Harness {
  const world = fakeWorld({ files: ENTRY_FILES, exec });
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    ...world.ports,
    git: { ...world.ports.git, headSha },
    cwd: REPO,
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
  };
  return { io, out, err, execCalls: world.execCalls };
}

const succeed = (call: ExecCall): { code: number; stdout: string; stderr: string } => ({
  code: 0,
  stdout: call.args.includes('--show-prefix') ? '\n' : '',
  stderr: '',
});

describe('cli/bench-failure-paths', () => {
  it('[regression] a build that fails after the before worktree exists is reported with its exit code and the worktree is removed', async () => {
    const run = benchIo(
      (call) => (isBuild(call) ? { code: 1, stdout: '', stderr: 'build failed' } : succeed(call)),
      async () => Promise.resolve('abc1234'),
    );
    expect(await runBenchCommand(ENTRY_ARGS, run.io)).toBe(7);
    expect(run.err).toStrictEqual([
      'better-effect bench: the build exited with code 1: build failed\n',
    ]);
    expect(run.out).toStrictEqual([]);
    expect(run.execCalls.filter(isAdd)).toHaveLength(1);
    expect(run.execCalls.filter(isRemove)).toHaveLength(1);
  });

  it('[regression] a failure that is not an Error is reported as text with the internal exit code and the worktree is removed', async () => {
    const reason = 'boom';
    let reads = 0;
    const run = benchIo(succeed, async () => {
      reads += 1;
      return new Promise((resolve, reject) => {
        if (reads === 1) resolve('abc1234');
        else Reflect.apply(reject, undefined, [reason]);
      });
    });
    expect(await runBenchCommand(ENTRY_ARGS, run.io)).toBe(ExitCode.INTERNAL);
    expect(run.err).toStrictEqual(['better-effect bench: boom\n']);
    expect(run.execCalls.filter(isRemove)).toHaveLength(1);
  });

  it('[regression] a before worktree that cannot be added is reported and nothing is removed', async () => {
    const run = benchIo(
      (call) => (isAdd(call) ? { code: 1, stdout: '', stderr: 'fatal: no head' } : succeed(call)),
      async () => Promise.resolve('abc1234'),
    );
    expect(await runBenchCommand(ENTRY_ARGS, run.io)).toBe(ExitCode.INTERNAL);
    expect(run.err).toStrictEqual([
      'better-effect bench: git worktree add failed: fatal: no head\n',
    ]);
    expect(run.execCalls.filter(isRemove)).toStrictEqual([]);
  });

  it('[regression] a bench error has an error shape with its name, message, code and exit code', () => {
    const error = new BenchError('runner/unknown', 2, 'unknown runner');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('BenchError');
    expect(error.message).toBe('unknown runner');
    expect(error.code).toBe('runner/unknown');
    expect(error.exitCode).toBe(2);
    expect(String(error)).toBe('BenchError: unknown runner');
  });

  it('[regression] an invocation that throws before it returns a promise is counted as a failure and frees its slot', async () => {
    const invoke: Invoke = () => refuse(new Error('sync'));
    const result = await runInvocations(
      invoke,
      {},
      { total: 10, warmup: 0, concurrency: 3 },
      ZERO_CLOCK,
    );
    expect(result.failures).toBe(10);
    expect(result.completed).toBe(0);
    expect(result.latenciesMs).toStrictEqual([]);
    expect(result.maxInFlight).toBeGreaterThanOrEqual(1);
    expect(result.maxInFlight).toBeLessThanOrEqual(3);
  });

  it('[regression] a config that fails to import falls back to the main of package.json', async () => {
    const dir = await makeProject({
      'rslib.config.ts': 'export default {;',
      'package.json': JSON.stringify({ name: 'x', main: 'dist/lambda.js' }),
    });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    expect(await readEntries(side, realPorts)).toStrictEqual({ lambda: 'src/lambda.ts' });
  });

  it('[regression] a package.json that is not valid JSON falls back to the default entry', async () => {
    const dir = await makeProject({ 'package.json': '{ not json' });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    expect(await readEntries(side, realPorts)).toStrictEqual({ index: 'src/index.ts' });
  });

  it('[regression] a cold-start child that prints text that is not JSON rejects with a syntax error', async () => {
    const world = fakeWorld({ exec: () => ({ code: 0, stdout: 'not json\n', stderr: '' }) });
    await expect(coldStart(COLD_ENTRY, {}, 1, world.ports)).rejects.toBeInstanceOf(SyntaxError);
  });

  it('[regression] a cold-start child that prints JSON without the start time rejects and names the entry', async () => {
    const world = fakeWorld({ exec: () => ({ code: 0, stdout: '{"other":1}\n', stderr: '' }) });
    await expect(coldStart(COLD_ENTRY, {}, 1, world.ports)).rejects.toThrow(
      'cold start of `lambda` printed no coldStartMs: {"other":1}',
    );
  });

  it('[regression] an entry that exports no handler is a recorded failure and does not reject', async () => {
    const dir = await makeProject({ 'lambda.mjs': 'export const other = 1;\n' });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    const series = await measureRuntime(
      side,
      { name: 'lambda', file: join(dir, 'lambda.mjs') },
      [{ name: 'one', event: {} }],
      realPorts,
      SMALL,
    );
    expect(series.failure).toBe('entry `lambda` exports no `handler` function');
    expect(series.proxy).toBe(false);
    expect(series.io).toBeUndefined();
  });

  it('[regression] disposing a fake upstream with a request still waiting finishes within a second and the request settles', async () => {
    const upstream = await startFakeUpstreams(50);
    const waiter = await startFakeUpstreams(10);
    const waiting = Promise.allSettled([fetch(upstream.url)]);
    await fetch(waiter.url);
    const started = performance.now();
    await upstream[Symbol.asyncDispose]();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(await waiting).toHaveLength(1);
    await waiter[Symbol.asyncDispose]();
  });
});
