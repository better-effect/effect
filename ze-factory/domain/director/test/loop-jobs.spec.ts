import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HEAVY_PROGRAM, memoryLanes } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue, HeavyRequest, Queued } from '@better-effect/zf-heavy-queue';
import { StateError, TICK_MS, serialLock, valueOp } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import type {
  ExecInput,
  HeavyJobs,
  HeavyLanes,
  LaneHolder,
  RunningJob,
} from '@better-effect/zf-ports';
import {
  SAMPLE_MAIN_CLONE,
  fakeExec,
  realTables,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { runDirector } from '../src/loop.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import {
  adoptAtStart,
  detachedOf,
  lanesBeside,
  placesAtStop,
  runExecOf,
} from '../src/loop-jobs.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const ON = { detachedJobs: { enabled: true } };
const RUN = { runId: 'r1', runDir: '/runs/r1' };
const OWNER = { kind: 'gate', slot: 'w-1', issue: 7, cancelled: () => false } as const;
const HEAVY: ExecInput = { command: HEAVY_PROGRAM, args: ['install'], cwd: '/t', timeout: 1000 };
const HOLDER: LaneHolder = {
  pid: 1,
  home: '/h',
  kind: 'gate',
  slot: 'w-1',
  issue: 7,
  label: 'preflight',
  since: 0,
};
const NONE = { finished: 0, adopted: 0, stale: 0, ended: 0 };

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const TICKS = 40;
const FLUSHES = 6;

interface Calls {
  readonly adopts: unknown[];
  readonly collects: unknown[];
  readonly starts: unknown[];
}

function fakeJobs(
  over: { readonly had?: string; readonly running?: () => readonly RunningJob[] } = {},
): { readonly jobs: HeavyJobs; readonly calls: Calls } {
  const calls: Calls = { adopts: [], collects: [], starts: [] };
  const outputOf = (stdout: string) => ({ code: 0, stdout, stderr: '' });
  const jobs: HeavyJobs = {
    adoptJobs: (input) => {
      calls.adopts.push(input);
      return valueOp({ ...NONE, adopted: input.runs.length });
    },
    execFor: (owner) => () => {
      calls.starts.push(owner);
      return valueOp(outputOf('detached'));
    },
    collect: (owner) => {
      calls.collects.push(owner);
      return valueOp(over.had === undefined ? undefined : outputOf(over.had));
    },
    running: over.running ?? (() => []),
    keepChildren: () => undefined,
    close: () => valueOp(undefined),
  };
  return { jobs, calls };
}

function wiringOf(
  jobs: HeavyJobs | undefined,
  enabled: boolean,
  kept: RunRecord,
): { readonly c: WiringContext; readonly base: TestDeps } {
  const base = testDeps({
    state: sampleState({ slots: [sampleSlot({ phase: 'running', run: kept })] }),
    plan: { config: sampleConfig({ detachedJobs: { enabled } }) },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, ...(jobs === undefined ? {} : { jobs }) },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    memory: newMemory(),
    commonDir: '/clone/.git',
    heavy: queueOf([]),
  };
  return { c, base };
}

function queueOf(ran: string[]): HeavyQueue {
  return {
    waitingSince: () => undefined,
    run: <A, E>(request: HeavyRequest, _cancelled: () => boolean, work: Op<A, E>) =>
      op<{ errors: E }>('fake-queue')(async (ctx): Promise<Queued<A>> => {
        ran.push(request.slot);
        const value = await ctx.use(work);
        return { kind: 'ran', value, waitMs: 0, runMs: 0 };
      }),
  };
}

describe('detached jobs in the director: unit tests generated from this BDD description: Given the config key detachedJobs, When the key is off or missing, Then each heavy command runs as before and the start only ends what is left; when it is on, Then a heavy command first asks for an adopted result, with none it waits in the queue and starts detached, a light command and a command of a session check never do, the adopted jobs that run take their part of the lanes, and the start adopts the jobs of the runs that the state holds', () => {
  it('[LPJ-01] the key off or missing gives no jobs and the plain exec, and the key on gives the jobs (valid, invalid)', async () => {
    const { jobs, calls } = fakeJobs();
    expect(detachedOf(sampleConfig(), { jobs })).toBeUndefined();
    expect(detachedOf({ detachedJobs: { enabled: false } }, { jobs })).toBeUndefined();
    expect(detachedOf(ON, {})).toBeUndefined();
    expect(detachedOf(ON, { jobs })).toBe(jobs);
    const plain = fakeExec([{ match: [HEAVY_PROGRAM] }]);
    await run(runExecOf(queueOf([]), OWNER, plain, { jobs: undefined, run: RUN })(HEAVY));
    expect(plain.calls).toHaveLength(1);
    expect(calls.collects).toStrictEqual([]);
  });

  it('[LPJ-02] an adopted result comes back with no place in the queue, and with none the command is queued and starts detached (valid)', async () => {
    const owner = { ...RUN, slot: 'w-1', kind: 'gate' };
    const queued: string[] = [];
    const plain = fakeExec([{ match: ['git'] }]);
    const had = fakeJobs({ had: 'adopted' });
    const first = await run(
      runExecOf(queueOf(queued), OWNER, plain, { jobs: had.jobs, run: RUN })(HEAVY),
    );
    expect(first).toMatchObject({ kind: 'ok', value: { stdout: 'adopted' } });
    expect(queued).toStrictEqual([]);
    const none = fakeJobs();
    const exec = runExecOf(queueOf(queued), OWNER, plain, { jobs: none.jobs, run: RUN });
    expect(await run(exec(HEAVY))).toMatchObject({ kind: 'ok', value: { stdout: 'detached' } });
    expect(queued).toStrictEqual(['w-1']);
    expect(none.calls.collects).toStrictEqual([owner]);
    expect(none.calls.starts).toStrictEqual([owner]);
    await run(exec({ command: 'git', args: ['status'], timeout: 1000 }));
    expect(plain.calls).toHaveLength(1);
    expect(none.calls.starts).toHaveLength(1);
  });

  it('[LPJ-03] an adopted job that runs takes a lane of its own group only, and the lane is free when it ends (valid)', async () => {
    const live: RunningJob[] = [{ slot: 'w-2', gate: 'preflight' }];
    const { jobs } = fakeJobs({ running: () => live });
    const input = { jobs, width: 2, longGates: ['preflight'] };
    const long = lanesBeside(memoryLanes(2), { ...input, group: 'long' });
    const short = lanesBeside(memoryLanes(2), { ...input, group: 'short' });
    const first = await run(long.take(HOLDER));
    expect(first).toMatchObject({ kind: 'ok', value: { lane: 0 } });
    expect(await run(long.take(HOLDER))).toStrictEqual({ kind: 'ok', value: undefined });
    for (const lane of [0, 1]) {
      expect(await run(short.take(HOLDER))).toMatchObject({ kind: 'ok', value: { lane } });
    }
    live.length = 0;
    expect(await run(long.take(HOLDER))).toMatchObject({ kind: 'ok', value: { lane: 1 } });
    if (first.kind === 'ok' && first.value !== undefined) await run(first.value.release());
    expect(await run(long.take(HOLDER))).toMatchObject({ kind: 'ok', value: { lane: 0 } });
  });

  it('[LPJ-09] an adopted job with no gate takes a prepare lane when the prepares are apart, and a short lane when they are not (valid, invalid)', async () => {
    const { jobs } = fakeJobs({ running: () => [{ slot: 'w-2' }] });
    const input = { jobs, width: 1, longGates: ['preflight'] };
    const taken = async (group: 'short' | 'prepare', preparesApart: boolean): Promise<boolean> => {
      const lanes = lanesBeside(memoryLanes(1), { ...input, group, preparesApart });
      const found = await run(lanes.take(HOLDER));
      return found.kind === 'ok' && found.value !== undefined;
    };
    expect(await taken('prepare', true)).toBe(false);
    expect(await taken('short', true)).toBe(true);
    expect(await taken('short', false)).toBe(false);
  });

  it('[LPJ-04] lanes that fail pass their failure on and hold no place, and with no jobs the lanes stay the same object (exceptional)', async () => {
    const broken = new StateError({ message: 'no folder', file: '/lanes', problems: [] });
    let fails = true;
    const inner = memoryLanes(1);
    const lanes: HeavyLanes = {
      take: (holder) =>
        op<{ errors: StateError }>('lanes-that-may-fail')(async (ctx) =>
          fails ? ctx.fail(broken) : ctx.use(inner.take(holder)),
        ),
    };
    const rest = { width: 1, longGates: [], group: 'short' } as const;
    expect(lanesBeside(lanes, { jobs: undefined, ...rest })).toBe(lanes);
    const beside = lanesBeside(lanes, { jobs: fakeJobs().jobs, ...rest });
    expect((await run(beside.take(HOLDER))).kind).toBe('failure');
    fails = false;
    expect(await run(beside.take(HOLDER))).toMatchObject({ kind: 'ok', value: { lane: 0 } });
  });

  it('[LPJ-05] the start gives the runs of the state to the adoption with the key on, and no run with the key off, and it never names a folder of a run to read (valid, invalid)', async () => {
    for (const enabled of [true, false]) {
      const { jobs, calls } = fakeJobs();
      const kept = sampleRun();
      const { c, base } = wiringOf(jobs, enabled, kept);
      await run(adoptAtStart(c));
      expect(calls.adopts).toStrictEqual([{ runs: enabled ? [kept] : [] }]);
      expect(base.log.events).toHaveLength(enabled ? 1 : 0);
    }
  });

  it('[LPJ-06] a start with no jobs port does nothing, and an adoption that breaks is one event and no fault (exceptional)', async () => {
    const none = wiringOf(undefined, true, sampleRun());
    expect((await run(adoptAtStart(none.c))).kind).toBe('ok');
    expect(none.base.log.events).toStrictEqual([]);
    const broken: HeavyJobs = {
      ...fakeJobs().jobs,
      adoptJobs: () => op('broken-adopt')(async () => Promise.reject(new TypeError('no disk'))),
    };
    const { c, base } = wiringOf(broken, true, sampleRun());
    expect((await run(adoptAtStart(c))).kind).toBe('ok');
    expect(base.log.events.map((event) => event.event)).toStrictEqual(['heavy-jobs-not-read']);
  });

  it('[LPJ-07] the loop adopts once, before it recovers a run (valid)', async () => {
    const order: string[] = [];
    const { jobs } = fakeJobs();
    const quiet = quietSteps();
    const parts = testDeps({
      texts: TEXTS,
      steps: {
        ...quiet,
        recoverAll: () => {
          order.push('recover');
          return valueOp([]);
        },
      },
    });
    const watched: HeavyJobs = {
      ...jobs,
      adoptJobs: () => {
        order.push('adopt');
        return valueOp(NONE);
      },
    };
    const stop = { ended: false };
    const finished = (async (): Promise<void> => {
      await run(
        runDirector(parts.plan, { ...parts.deps, jobs: watched }),
        {},
        { clock: parts.clock },
      );
      stop.ended = true;
    })();
    parts.signals.send('SIGINT');
    for (let count = 0; count < TICKS && !stop.ended; count += 1) {
      for (let flush = 0; flush < FLUSHES; flush += 1) await parts.clock.advance(0);
      await parts.clock.advance(TICK_MS);
    }
    await finished;
    expect(order).toStrictEqual(['adopt', 'recover']);
  });

  it('[LPJ-10] the places at a stop ask for the kinds that end with the runner, and a queue with no places gives none (valid, invalid, exceptional)', () => {
    const kinds = ['gate', 'prepare', 'request', 'upkeep'] as const;
    const asked: string[] = [];
    const queue: Pick<HeavyQueue, 'places'> = {
      places: (isLost) => {
        asked.push(kinds.filter((kind) => isLost(kind)).join(' '));
        return [];
      },
    };
    expect(placesAtStop(queue, fakeJobs().jobs)).toStrictEqual([]);
    expect(placesAtStop(queue, undefined)).toStrictEqual([]);
    expect(asked).toStrictEqual(['request upkeep', 'gate prepare request upkeep']);
    expect(placesAtStop(queueOf([]), undefined)).toStrictEqual([]);
  });

  it.each(['check', 'request', 'upkeep'] as const)(
    '[LPJ-08] a heavy command of the kind %s is queued and runs on the plain exec, with the jobs given too (exceptional)',
    async (kind) => {
      const queued: string[] = [];
      const plain = fakeExec([{ match: [HEAVY_PROGRAM] }]);
      const { jobs, calls } = fakeJobs({ had: 'adopted' });
      const owner = { ...OWNER, kind };
      await run(runExecOf(queueOf(queued), owner, plain, { jobs, run: RUN })(HEAVY));
      expect(queued).toStrictEqual(['w-1']);
      expect(plain.calls).toHaveLength(1);
      expect(calls).toStrictEqual({ adopts: [], collects: [], starts: [] });
    },
  );
});
