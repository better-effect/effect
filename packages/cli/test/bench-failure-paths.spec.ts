import { op, panic, run } from '@better-effect/core';
import { fakeClock } from '@better-effect/kernel';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { readEntries } from '../src/bench/bundle.ts';
import { runInvocations } from '../src/bench/driver.ts';
import type { Invoke } from '../src/bench/driver.ts';
import { startFakeUpstreams } from '../src/bench/fakes-http.ts';
import { coldStart, measureRuntime } from '../src/bench/runtime.ts';
import type { RuntimeEntry, RuntimeOptions } from '../src/bench/runtime.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const COLD_ENTRY: RuntimeEntry = { name: 'lambda', file: '/w/dist/lambda.mjs' };
const SMALL: RuntimeOptions = {
  rounds: 1,
  invocations: 5,
  warmup: 1,
  concurrency: 2,
  loopIterations: 5,
  coldStartRuns: 0,
  memory: false,
  latency: 1,
};

describe('cli/bench-failure-paths', () => {
  it('[BEX-01] a two-argument runner error keeps its code and message and carries no exit code', () => {
    const error = new BenchError('runner/unknown', 'unknown runner');
    const prototype: unknown = Object.getPrototypeOf(error);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('BenchError');
    expect(error.message).toBe('unknown runner');
    expect(error.code).toBe('runner/unknown');
    expect(String(error)).toBe('BenchError: unknown runner');
    expect('exitCode' in error).toBe(false);
    expect(typeof prototype === 'object' && prototype !== null).toBe(true);
    if (typeof prototype !== 'object' || prototype === null) return;
    expect('exitCode' in prototype).toBe(false);
    expect(error.toJSON()).toStrictEqual({
      name: 'BenchError',
      code: 'runner/unknown',
      message: 'unknown runner',
    });
  });

  it('[regression] an invocation that throws before it returns a promise is counted as a failure and frees its slot', async () => {
    const invoke: Invoke = () => panic(new Error('sync'));
    const result = await runInvocations(
      invoke,
      {},
      { total: 10, warmup: 0, concurrency: 3 },
      { clock: fakeClock() },
    );
    expect(result.failures).toBe(10);
    expect(result.completed).toBe(0);
    expect(result.latencies).toStrictEqual([]);
    expect(result.maxInFlight).toBeGreaterThanOrEqual(1);
    expect(result.maxInFlight).toBeLessThanOrEqual(3);
  });

  it('[regression] a config that fails to import falls back to the main of package.json', async () => {
    const dir = await makeProject({
      'rslib.config.ts': 'export default {;',
      'package.json': JSON.stringify({ name: 'x', main: 'dist/lambda.js' }),
      'src/lambda.ts': 'export const lambda = 1;\n',
    });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    expect(await valueOfOp(readEntries(side, realPorts))).toStrictEqual({
      lambda: 'src/lambda.ts',
    });
  });

  it('[regression] a package.json that is not valid JSON falls back to the default entry', async () => {
    const dir = await makeProject({
      'package.json': '{ not json',
      'src/index.ts': 'export const index = 1;\n',
    });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    expect(await valueOfOp(readEntries(side, realPorts))).toStrictEqual({
      index: 'src/index.ts',
    });
  });

  it('[regression] a cold-start child that prints text that is not JSON rejects with a syntax error', async () => {
    const world = fakeWorld({ exec: () => ({ code: 0, stdout: 'not json\n', stderr: '' }) });
    await expect(coldStart(COLD_ENTRY, {}, 1, world.ports)).rejects.toBeInstanceOf(SyntaxError);
  });

  it('[regression] a cold-start child that prints JSON without the start time rejects and names the entry', async () => {
    const world = fakeWorld({ exec: () => ({ code: 0, stdout: '{"other":1}\n', stderr: '' }) });
    await expect(coldStart(COLD_ENTRY, {}, 1, world.ports)).rejects.toThrow(
      'cold start of `lambda` printed no coldStart: {"other":1}',
    );
  });

  it('[regression] an entry that exports no handler is a recorded failure and does not reject', async () => {
    const dir = await makeProject({ 'lambda.mjs': 'export const other = 1;\n' });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    const series = await valueOfOp(
      measureRuntime(
        side,
        { name: 'lambda', file: join(dir, 'lambda.mjs') },
        [{ name: 'one', event: {} }],
        realPorts,
        SMALL,
      ),
    );
    expect(series.failure).toBe('entry `lambda` exports no `handler` function');
    expect(series.proxy).toBe(false);
    expect(series.io).toBeUndefined();
  });

  it('[regression] disposing a fake upstream with a request still waiting finishes within a second and the request settles', async () => {
    const upstream = await startFakeUpstreams(50);
    const waiter = await startFakeUpstreams(10);
    const waiting = run(
      op('waitingFetch')(async (ctx) => fetch(upstream.url, { signal: ctx.signal })),
    );
    await fetch(waiter.url);
    const started = performance.now();
    await upstream[Symbol.asyncDispose]();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(['ok', 'defect']).toContain((await waiting).kind);
    await waiter[Symbol.asyncDispose]();
  });
});
