import { op, panic, run } from '@better-effect/kernel';
import type { Op, RunHook } from '@better-effect/kernel';
import type { LoopDeps } from '@better-effect/zf-director';
import { fakeTelemetry } from '@better-effect/zf-director/testkit';
import { memoryAttempts } from '@better-effect/zf-effects/testkit';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { memoryLanes } from '@better-effect/zf-heavy-queue';
import { DEFAULT_OTEL } from '@better-effect/zf-model';
import type { OtelConfig } from '@better-effect/zf-model';
import {
  FAKE_PID,
  fakeExec,
  fakeFiles,
  fakeGit,
  fakeLog,
  fakeSessionHost,
  fakeSignals,
  sampleConfig,
  sampleFlags,
  samplePlan,
} from '@better-effect/zf-testkit';
import type { LiveTracing, TracingInput } from '@better-effect/zf-tracing';
import { describe, expect, it } from '@rstest/core';
import { otelOf, runPlan, traceSwitch } from '../src/contribute-run.ts';
import type { GoEnd } from '../src/contribute-run.ts';
import { JOBS } from '@better-effect/zf-registry';

const ON: OtelConfig = Object.freeze({ ...DEFAULT_OTEL, enabled: true });

function planOf(otel: OtelConfig | undefined, flag = false): GoEnd['plan'] {
  const config = { ...sampleConfig(), ...(otel === undefined ? {} : { otel }) };
  return samplePlan({ config, flags: sampleFlags(flag ? { otel: true } : {}) });
}

function depsOf(over: Partial<LoopDeps> = {}): LoopDeps {
  const unused = (): never => panic(new Error('a start with no rule pages stops before this'));
  const attempts = memoryAttempts();
  return {
    clock: { now: () => 0, sleep: async () => Promise.resolve() },
    exec: fakeExec([]),
    files: fakeFiles({ pid: FAKE_PID }),
    signals: fakeSignals(),
    log: fakeLog(),
    host: { pid: FAKE_PID, hostName: 'mbp', userHome: '/home/octo' },
    env: {},
    harnesses: fakeHarnesses({}),
    jobPlugins: JOBS,
    steps: unused,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    attempts: () => attempts,
    lanes: memoryLanes,
    telemetry: fakeTelemetry().of,
    core: () => fakeSessionHost(),
    tracker: unused,
    git: () => fakeGit(),
    board: unused,
    token: unused,
    ...over,
  };
}

function rig() {
  const inputs: TracingInput[] = [];
  const hooked: string[] = [];
  const parents: (string | undefined)[] = [];
  let closed = 0;
  const traces = traceSwitch();
  const hook: RunHook = async (name, deps, _ctx, next) => {
    hooked.push(name);
    parents.push(traces.parent());
    return next(deps);
  };
  const live: LiveTracing = {
    hook,
    parent: () => 'the parent',
    tracing: {
      run: (_place, work) => work,
      root: (_place, work) => work,
      runEnded: () => undefined,
      startEnded: () => undefined,
    },
    close: op('close')(async () => {
      closed += 1;
      return Promise.resolve();
    }),
  };
  const start = (input: TracingInput): Op<LiveTracing> =>
    op('start')(async () => {
      inputs.push(input);
      return Promise.resolve(live);
    });
  return { inputs, hooked, parents, traces, start, closed: () => closed };
}

function goOf(plan: GoEnd['plan']): GoEnd {
  const read = (): never => panic(new Error('no reload here'));
  return {
    kind: 'go',
    plan,
    harnesses: [],
    reload: { configPath: 'c.json', configOf: read, answerOf: read, jobsOf: read },
  };
}

describe('the one place of the run hook: unit tests generated from this BDD description: Given a plan, When the key otel.enabled is off, Then the director runs with no hook and nothing starts; When the key or the flag --otel is on, Then the ops of the director run through the hook, a child process can ask for the parent only while the director runs, and the telemetry closes at the end, also when the director ends with a problem or a throw', () => {
  it('[CRUN-01] with the key off nothing starts, and the end is the same as with it on (valid)', async () => {
    const off = rig();
    const on = rig();
    const plain = await run(runPlan(goOf(planOf(undefined)), depsOf(), off));
    const traced = await run(runPlan(goOf(planOf(ON)), depsOf(), on));
    expect(traced).toStrictEqual(plain);
    expect([off.inputs, off.hooked, off.closed()]).toStrictEqual([[], [], 0]);
    expect(on.inputs.map((input) => input.config)).toStrictEqual([ON]);
    expect(on.hooked).toContain('run-director');
    expect(on.parents.every((parent) => parent === 'the parent')).toBe(true);
    expect([on.closed(), on.traces.parent()]).toStrictEqual([1, undefined]);
  });

  it('[CRUN-02] the flag wins over the config and keeps the other values (valid)', () => {
    expect(otelOf(planOf(undefined))).toStrictEqual(DEFAULT_OTEL);
    expect(otelOf(planOf(undefined, true))).toStrictEqual(ON);
    expect(otelOf(planOf({ ...DEFAULT_OTEL, sample: 0.5 }, true))).toStrictEqual({
      ...ON,
      sample: 0.5,
    });
  });

  it('[CRUN-03] a switch with no parent gives none (invalid)', () => {
    const traces = traceSwitch();
    expect(traces.parent()).toBeUndefined();
    traces.use(() => 'one');
    expect(traces.parent()).toBe('one');
    traces.use(undefined);
    expect(traces.parent()).toBeUndefined();
  });

  it('[CRUN-04] a director that throws still closes the telemetry, and the throw stays (exceptional)', async () => {
    const found = rig();
    const boom = new Error('broken files');
    const files = { ...depsOf().files, readText: () => panic(boom) };
    const ended = await run(runPlan(goOf(planOf(ON)), depsOf({ files }), found));
    expect(ended.kind).not.toBe('aborted');
    expect([found.closed(), found.traces.parent()]).toStrictEqual([1, undefined]);
  });
});
