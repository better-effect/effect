import { join } from 'node:path';
import { fakeClock } from '@better-effect/kernel';
import { afterAll, describe, expect, it } from '@rstest/core';
import { hostWait } from '../../../kernel/test/support/host-timers.ts';
import { runInvocations } from '../../src/bench/driver.ts';
import { startFakeUpstreams } from '../../src/bench/fakes-http.ts';
import { RUNTIME_DEFAULTS, coldStart, measureRuntime } from '../../src/bench/runtime.ts';
import type { RuntimeEntry, RuntimeOptions } from '../../src/bench/runtime.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';
import { valueOfOp } from '../support/op-value.ts';

const ENTRY: RuntimeEntry = { name: 'lambda', file: '/w/dist/lambda.mjs' };

function execReturning(results: readonly ExecResult[]): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args]);
      const result = results[Math.min(calls.length - 1, results.length - 1)] ?? {
        code: 0,
        stdout: '',
        stderr: '',
      };
      return Promise.resolve(result);
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}

function fsWithTestScript(script: string): Fs {
  const text = JSON.stringify({ name: 'x', scripts: { test: script } });
  return {
    readText: async (path) =>
      path.endsWith('package.json')
        ? Promise.resolve(text)
        : Promise.reject(new Error(`missing: ${path}`)),
    writeText: async () => Promise.resolve(),
    exists: async (path) => Promise.resolve(path.endsWith('package.json')),
    list: async () => Promise.resolve([]),
    rename: async () => Promise.resolve(),
    remove: async () => Promise.resolve(),
  };
}

const SMALL: RuntimeOptions = {
  rounds: 2,
  invocations: 20,
  warmup: 2,
  concurrency: 4,
  loopIterations: 50,
  coldStartRuns: 0,
  memory: false,
  latency: 1,
};

afterAll(cleanupProjects);

describe('bench runtime', () => {
  it('[bench-runtime] the fake upstream answers after the configured latency', async () => {
    const upstream = await startFakeUpstreams(20);
    const started = performance.now();
    const response = await fetch(upstream.url);
    const body: unknown = await response.json();
    const elapsed = performance.now() - started;
    expect(response.status).toBe(200);
    expect(body).toStrictEqual({ ok: true });
    expect(elapsed).toBeGreaterThanOrEqual(15);
    expect(elapsed).toBeLessThan(1000);
    await upstream[Symbol.asyncDispose]();
    await expect(fetch(upstream.url)).rejects.toThrow('fetch failed');
  });

  it('[bench-runtime] the driver makes N invocations with concurrency C', async () => {
    let calls = 0;
    let inFlight = 0;
    let highest = 0;
    const invoke = async (): Promise<void> => {
      calls += 1;
      inFlight += 1;
      highest = Math.max(highest, inFlight);
      await hostWait(2);
      inFlight -= 1;
    };
    const result = await runInvocations(
      invoke,
      {},
      { total: 50, warmup: 5, concurrency: 8 },
      { clock: fakeClock() },
    );
    expect(calls).toBe(55);
    expect(result.completed).toBe(50);
    expect(result.failures).toBe(0);
    expect(highest).toBe(8);
    expect(result.maxInFlight).toBe(8);
    expect(result.latencies).toHaveLength(50);
  });

  it('[bench-runtime] a rejecting invocation is counted, not thrown', async () => {
    const invoke = async (): Promise<never> => Promise.reject(new Error('nope'));
    const result = await runInvocations(
      invoke,
      {},
      { total: 10, warmup: 0, concurrency: 2 },
      { clock: fakeClock() },
    );
    expect(result.failures).toBe(10);
    expect(result.completed).toBe(0);
  });

  it('[CP-3] latencies and elapsed come from the monotonic reading of the context clock', async () => {
    const clock = fakeClock();
    const invoke = async (): Promise<void> => {
      await clock.advance(5);
    };
    const result = await runInvocations(
      invoke,
      {},
      { total: 4, warmup: 0, concurrency: 1 },
      { clock },
    );
    expect(result.latencies).toStrictEqual([5, 5, 5, 5]);
    expect(result.elapsed).toBe(20);
  });

  it('[CP-4] a context clock without a monotonic reading is measured with now()', async () => {
    let ticks = 0;
    const clock = {
      now: (): number => {
        ticks += 3;
        return ticks;
      },
      sleep: async (): Promise<void> => Promise.resolve(),
    };
    const result = await runInvocations(
      async () => Promise.resolve(),
      {},
      { total: 4, warmup: 0, concurrency: 1 },
      { clock },
    );
    expect(result.latencies).toStrictEqual([3, 3, 3, 3]);
    expect(result.elapsed).toBe(27);
  });

  it('[bench-runtime] without a context the driver measures with the host clock', async () => {
    const result = await runInvocations(
      async () => Promise.resolve(),
      {},
      { total: 6, warmup: 0, concurrency: 2 },
    );
    expect(result.latencies).toHaveLength(6);
    expect(Number.isFinite(result.elapsed)).toBe(true);
    expect(result.elapsed).toBeGreaterThanOrEqual(0);
  });

  it('[bench-runtime] cold start spawns a fresh process per run', async () => {
    const results = [10, 12, 11, 13].map((ms): ExecResult => ({
      code: 0,
      stdout: `${JSON.stringify({ coldStart: ms })}\n`,
      stderr: '',
    }));
    const { ports, calls } = execReturning(results);
    const result = await coldStart(ENTRY, { path: '/' }, 4, ports);
    expect(calls).toHaveLength(4);
    expect(calls.every((call) => call.some((part) => part.includes(ENTRY.file)))).toBe(true);
    expect(result.n).toBe(4);
    expect(result.median).toBe(11.5);
    expect(result.unit).toBe('ms');
  });

  it('[bench-runtime] a cold-start child that fails rejects with its error output', async () => {
    const { ports } = execReturning([{ code: 1, stdout: '', stderr: 'cannot import' }]);
    await expect(coldStart(ENTRY, {}, 3, ports)).rejects.toThrow('cannot import');
  });

  it('[bench-runtime] no fixtures means the test suite is the proxy workload', async () => {
    const json = JSON.stringify({
      testResults: [
        {
          name: 'a.test.ts',
          assertionResults: [{ fullName: 'adds', status: 'passed', duration: 2 }],
        },
      ],
    });
    const { ports, calls } = execReturning([{ code: 0, stdout: json, stderr: '' }]);
    const side: Worktree = { path: '/w', gitSha: 'aaa111' };
    const result = await valueOfOp(
      measureRuntime(side, ENTRY, [], {
        ...ports,
        fs: fsWithTestScript('vitest run'),
      }),
    );
    expect(result.proxy).toBe(true);
    expect(result.failure).toBeUndefined();
    expect(calls).toHaveLength(5);
  });

  it('[bench-runtime] an entry that throws is a recorded failure and the bench continues', async () => {
    const dir = await makeProject({
      'bad.mjs': "export const handler = async () => { throw new Error('bad entry'); };\n",
      'ok.mjs':
        'export const handler = async (event) => ({ statusCode: 200, body: String(event) });\n',
    });
    const side: Worktree = { path: dir, gitSha: 'aaa111' };
    const fixtures = [{ name: 'one', event: { path: '/' } }];
    const bad = await valueOfOp(
      measureRuntime(side, { name: 'bad', file: join(dir, 'bad.mjs') }, fixtures, realPorts, SMALL),
    );
    expect(bad.failure).toContain('bad entry');
    expect(bad.io).toBeUndefined();
    expect(bad.loop).toBeUndefined();
    const ok = await valueOfOp(
      measureRuntime(side, { name: 'ok', file: join(dir, 'ok.mjs') }, fixtures, realPorts, SMALL),
    );
    expect(ok.failure).toBeUndefined();
    expect(ok.proxy).toBe(false);
    expect(ok.io?.throughput.n).toBe(SMALL.rounds);
    expect(ok.loop?.n).toBe(SMALL.rounds);
  });

  it('[bench-runtime] the defaults are those of the harness', () => {
    expect(RUNTIME_DEFAULTS).toMatchObject({
      rounds: 5,
      invocations: 1000,
      warmup: 100,
      concurrency: 32,
      loopIterations: 10_000,
      coldStartRuns: 30,
      latency: 5,
    });
  });
});
