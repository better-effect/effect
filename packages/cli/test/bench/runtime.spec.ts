/*
Feature: runtime behaviour in the before/after harness (HM-03, HM-04, HM-05, HM-07)
  As someone who must show that migrating did not make the service slower or hungrier
  I want each entry driven with the project's own fixtures against local fake upstreams
  So that throughput, latency, tight-loop cost, memory and cold start can be compared before and after

  Background:
    Given an entry is a module that exports `handler(event, context)` and a fixture is an event found in the project's tests
    And the sizes of a run (rounds, invocations, warm-up, concurrency, loop iterations, cold-start runs, latency) are options with the documented defaults

  Scenario: the fake upstream answers after the configured latency
    Given a fake upstream with a latency of 20 ms
    When a request is sent to its url
    Then the answer is 200 with the body {"ok":true}, it arrives after about 20 ms, and after disposal the server refuses connections

  Scenario: the driver makes N invocations with concurrency C
    Given an invoke function that takes a moment and tracks how many calls are in flight
    When runInvocations runs 50 measured calls after 5 warm-up calls with concurrency 8
    Then the function was called 55 times, 50 were measured and completed, none failed, and at most and at least 8 were in flight at once
    And one latency is recorded per measured call

  Scenario: a rejecting invocation is counted, not thrown
    Given an invoke function that always rejects
    When runInvocations runs 10 measured calls
    Then failures is 10, completed is 0 and no error is thrown

  Scenario: cold start spawns a fresh process per run
    Given an Exec that answers every start with {"coldStartMs": <n>} for the values 10, 12, 11 and 13
    When coldStart runs 4 times
    Then Exec was called 4 times, each call names the entry file, and the series has n 4 and median 11.5 in ms

  Scenario: a cold-start child that fails rejects with its error output
    Given an Exec whose child exits with code 1 and prints "cannot import"
    When coldStart runs
    Then it rejects with a message containing "cannot import"

  Scenario: no fixtures means the test suite is the proxy workload
    Given no fixtures and a worktree whose test script is "vitest run"
    When measureRuntime runs
    Then the result is labelled proxy, the tests ran 5 times through Exec and no failure is recorded

  Scenario: an entry that throws is a recorded failure and the bench continues
    Given one entry that throws on every call and one that works, both with a fixture
    When measureRuntime runs for each with small options
    Then the failing entry gives a failure naming its error and no series, without rejecting
    And the working entry gives io, loop series with n equal to the rounds, is not proxy and has no failure

  Scenario: the defaults are those of the harness
    Then the defaults are 5 rounds, 1000 invocations, 100 warm-up, concurrency 32, 10000 loop iterations, 30 cold starts and 5 ms latency

Unit tests are generated from this BDD description.
*/
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runInvocations } from '../../src/bench/driver.ts';
import { startFakeUpstreams } from '../../src/bench/fakes-http.ts';
import { RUNTIME_DEFAULTS, coldStart, measureRuntime } from '../../src/bench/runtime.ts';
import type { RuntimeEntry, RuntimeOptions } from '../../src/bench/runtime.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Clock, Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';

const ENTRY: RuntimeEntry = { name: 'lambda', file: '/w/dist/lambda.mjs' };

/** A clock that advances by one millisecond per reading. */
function steppingClock(): Clock {
  let now = 0;
  return {
    nowMs: () => {
      now += 1;
      return now;
    },
  };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function execReturning(results: readonly ExecResult[]): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: (command, args): Promise<ExecResult> => {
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
    readText: (path) =>
      path.endsWith('package.json')
        ? Promise.resolve(text)
        : Promise.reject(new Error(`missing: ${path}`)),
    writeText: () => Promise.resolve(),
    exists: (path) => Promise.resolve(path.endsWith('package.json')),
    list: () => Promise.resolve([]),
    rename: () => Promise.resolve(),
    remove: () => Promise.resolve(),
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
  latencyMs: 1,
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
    expect(body).toEqual({ ok: true });
    expect(elapsed).toBeGreaterThanOrEqual(15);
    expect(elapsed).toBeLessThan(1000);
    await upstream[Symbol.asyncDispose]();
    await expect(fetch(upstream.url)).rejects.toThrow();
  });

  it('[bench-runtime] the driver makes N invocations with concurrency C', async () => {
    let calls = 0;
    let inFlight = 0;
    let highest = 0;
    const invoke = async (): Promise<void> => {
      calls += 1;
      inFlight += 1;
      highest = Math.max(highest, inFlight);
      await pause(2);
      inFlight -= 1;
    };
    const result = await runInvocations(
      invoke,
      {},
      { total: 50, warmup: 5, concurrency: 8 },
      steppingClock(),
    );
    expect(calls).toBe(55);
    expect(result.completed).toBe(50);
    expect(result.failures).toBe(0);
    expect(highest).toBe(8);
    expect(result.maxInFlight).toBe(8);
    expect(result.latenciesMs).toHaveLength(50);
  });

  it('[bench-runtime] a rejecting invocation is counted, not thrown', async () => {
    const invoke = (): Promise<never> => Promise.reject(new Error('nope'));
    const result = await runInvocations(
      invoke,
      {},
      { total: 10, warmup: 0, concurrency: 2 },
      steppingClock(),
    );
    expect(result.failures).toBe(10);
    expect(result.completed).toBe(0);
  });

  it('[bench-runtime] cold start spawns a fresh process per run', async () => {
    const results = [10, 12, 11, 13].map((ms): ExecResult => ({
      code: 0,
      stdout: `${JSON.stringify({ coldStartMs: ms })}\n`,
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
    const result = await measureRuntime(side, ENTRY, [], {
      ...ports,
      fs: fsWithTestScript('vitest run'),
    });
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
    const bad = await measureRuntime(
      side,
      { name: 'bad', file: join(dir, 'bad.mjs') },
      fixtures,
      realPorts,
      SMALL,
    );
    expect(bad.failure).toContain('bad entry');
    expect(bad.io).toBeUndefined();
    expect(bad.loop).toBeUndefined();
    const ok = await measureRuntime(
      side,
      { name: 'ok', file: join(dir, 'ok.mjs') },
      fixtures,
      realPorts,
      SMALL,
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
      latencyMs: 5,
    });
  });
});
