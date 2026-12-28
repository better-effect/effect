import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, err, fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DROPPED_TEXT, heavyQueue, memoryLanes } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue, HeavyRequest, Queued } from '@better-effect/zf-heavy-queue';
import { patchSlot } from '@better-effect/zf-state';
import {
  DEFAULT_CPU_TARGET,
  ExecError,
  HOME_VARIABLE,
  StateError,
  freshTiming,
  homeOf,
  isoOf,
  privateRootOf,
  serialLock,
  valueOp,
} from '@better-effect/zf-model';
import type {
  ExecInput,
  ExecOutput,
  HeavyLanes,
  LaneGroup,
  LaneHolder,
} from '@better-effect/zf-ports';
import {
  SAMPLE_ISSUE,
  SAMPLE_SLOT,
  fakeExec,
  fakeLog,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeExec } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { heavyQueueOf } from '../src/loop-heavy.ts';
import { prepareContextOf, requestContextOf } from '../src/wiring-deps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const OTHER_SLOT = 'mbp-worker-2';
const OTHER_ISSUE = 77;
const HOLD_MS = 15;
const ANY_NUMBER: unknown = expect.any(Number);
const ANY_TEXT: unknown = expect.any(String);
const BASE = { mainSha: 'abc', dirty: [], newerSelf: false };

function heavyOf(base: TestDeps, lanes: HeavyLanes, width = 1) {
  return heavyQueue(
    {
      clock: DEFAULT_CLOCK,
      log: base.log,
      lanes,
      shortLanes: lanes,
      pid: 1,
      home: '/h',
    },
    { width, shortWidth: width, slowWaitMs: 600_000, pollMs: 1 },
  );
}

function contextOf(over: { readonly width?: number } = {}): {
  readonly c: WiringContext;
  readonly base: TestDeps;
  readonly exec: FakeExec;
} {
  const base = testDeps({
    state: sampleState({
      slots: [
        sampleSlot({ phase: 'running', run: sampleRun() }),
        sampleSlot({ slot: OTHER_SLOT, phase: 'running', run: sampleRun({ issue: OTHER_ISSUE }) }),
      ],
    }),
  });
  const width = over.width ?? 1;
  const exec = fakeExec([{ match: ['pnpm'] }, { match: ['git'] }]);
  const c: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, exec },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    memory: newMemory(),
    commonDir: '/clone/.git',
    heavy: heavyOf(base, memoryLanes(width), width),
  };
  return { c, base, exec };
}

function overlapExec(): {
  readonly exec: (input: ExecInput) => Op<ExecOutput, ExecError>;
  readonly peak: () => number;
  readonly done: () => number;
} {
  let active = 0;
  let peak = 0;
  let done = 0;
  return {
    exec: () =>
      op<{ errors: ExecError }>('overlap-exec')(async (ctx) => {
        active += 1;
        peak = Math.max(peak, active);
        await ctx.sleep(HOLD_MS);
        active -= 1;
        done += 1;
        return { code: 0, stdout: '', stderr: '' };
      }),
    peak: () => peak,
    done: () => done,
  };
}

function prepareExec(c: WiringContext, slot: string, issue: number, signal = { aborted: false }) {
  return prepareContextOf(c, {
    claimed: sampleClaimed({ slot, issue }),
    base: BASE,
    signal,
  }).exec;
}

const INSTALL: ExecInput = { command: 'pnpm', args: ['install'], timeout: 1000 };

async function waitedContext(
  times: readonly { readonly waitMs: number; readonly runMs: number }[],
): Promise<WiringContext> {
  const { c } = contextOf();
  const left = [...times];
  const heavy: HeavyQueue = {
    waitingSince: () => undefined,
    run: <A, E>(
      _request: HeavyRequest,
      _cancelled: () => boolean,
      work: Op<A, E>,
    ): Op<Queued<A>, E> =>
      op<{ errors: E }>('timed-queue')(async (ctx): Promise<Queued<A>> => {
        const time = left.shift() ?? { waitMs: 0, runMs: 0 };
        return { kind: 'ran', value: await ctx.use(work), ...time };
      }),
  };
  const claimed = isoOf(c.deps.clock.now() - 60_000);
  await run(
    patchSlot(c.cell, SAMPLE_SLOT, (record) =>
      record.run === null
        ? record
        : { ...record, run: { ...record.run, timing: freshTiming('claim-an-item', claimed) } },
    ),
  );
  return { ...c, heavy };
}

describe('wiring-heavy: unit tests generated from this BDD description: Given a wiring context with a heavy queue of width 1, When the prepare context and the request context build their exec, Then a pnpm command of a prepare step waits in the queue as kind prepare and one that a model asked for as kind request, for the slot and the issue of the run, a git command never waits, a waiting command of an aborted run is dropped with the heavy queue error, two slots never run two heavy commands at once, the loop builds the queue from the config with the lanes of the caller and the host pid, a lane that cannot be used lets the command run, and the request context keeps the marks of the inputs in the run', () => {
  it('[ADWH-01] a pnpm command of the prepare context is queued as a prepare job of its slot and issue, and a git command is not queued (valid)', async () => {
    const { c, base, exec: calls } = contextOf();
    const exec = prepareExec(c, SAMPLE_SLOT, SAMPLE_ISSUE);
    await run(
      exec({ command: 'pnpm', args: ['install'], timeout: 1000, logFile: '/r/prepare-1.log' }),
    );
    await run(exec({ command: 'git', args: ['status'], timeout: 1000 }));
    expect(base.log.events.map((event) => [event.slot, event.event, event.detail])).toStrictEqual([
      [
        SAMPLE_SLOT,
        'heavy-queued',
        {
          job: ANY_TEXT,
          group: 'short',
          kind: 'prepare',
          label: 'prepare-1.log',
          issue: SAMPLE_ISSUE,
          ahead: 0,
        },
      ],
      [
        SAMPLE_SLOT,
        'heavy-started',
        {
          job: ANY_TEXT,
          kind: 'prepare',
          group: 'short',
          label: 'prepare-1.log',
          waitMs: ANY_NUMBER,
          lane: 0,
          passed: 0,
        },
      ],
      [SAMPLE_SLOT, 'heavy-ended', expect.objectContaining({ result: 'ok', kind: 'prepare' })],
    ]);
    expect(calls.calls.map((call) => call.command)).toStrictEqual(['pnpm', 'git']);
  });

  it('[ADWH-02] a pnpm command of the request context is queued as a request job with the issue of the run of the slot, and issue 0 when the slot holds no run (valid, exceptional)', async () => {
    const { c, base } = contextOf();
    const input: ExecInput = { command: 'pnpm', args: ['nx', 'show'], timeout: 1000 };
    await run(requestContextOf(c, OTHER_SLOT, { aborted: false }).exec(input));
    await run(requestContextOf(c, 'nobody', { aborted: false }).exec(input));
    const queued = base.log.events.filter((event) => event.event === 'heavy-queued');
    expect(
      queued.map((event) => [event.slot, event.detail?.['kind'], event.detail?.['issue']]),
    ).toStrictEqual([
      [OTHER_SLOT, 'request', OTHER_ISSUE],
      ['nobody', 'request', 0],
    ]);
  });

  it('[ADWH-11] a pnpm command of the request context asks to follow, so a live session is answered before a fresh prepare, and a prepare command does not (valid, invalid)', async () => {
    const { c, exec: calls } = contextOf();
    const input: ExecInput = { command: 'pnpm', args: ['nx', 'show'], timeout: 1000 };
    await run(requestContextOf(c, OTHER_SLOT, { aborted: false }).exec(input));
    await run(prepareExec(c, SAMPLE_SLOT, SAMPLE_ISSUE)(input));
    expect(calls.calls.map((call) => call.follows)).toStrictEqual([true, undefined]);
  });

  it('[RSM-62] the prepare context and the request context name the private folder of the run under the home folder, and a slot with no run names none (valid, invalid)', () => {
    const { c } = contextOf();
    const claimed = sampleClaimed({ slot: SAMPLE_SLOT, issue: SAMPLE_ISSUE });
    const root = privateRootOf(homeOf(c.deps.env, c.deps.host.userHome));
    const signal = { aborted: false };
    expect(prepareContextOf(c, { claimed, base: BASE, signal }).privateDir).toBe(
      `${root}/${claimed.runId}`,
    );
    const other = c.cell.get().slots.find((slot) => slot.slot === OTHER_SLOT)?.run;
    expect(requestContextOf(c, OTHER_SLOT, signal).privateDir).toBe(
      `${root}/${other?.runId ?? ''}`,
    );
    expect(requestContextOf(c, 'nobody', signal).privateDir).toBeUndefined();
  });

  it('[ADWH-30] the record of the request context keeps the marks of the inputs in the run, a record without them changes none, and a slot with no run stays as it is (valid, exceptional)', async () => {
    const { c } = contextOf();
    const signal = { aborted: false };
    const record = requestContextOf(c, OTHER_SLOT, signal).record;
    const runOf = () => c.cell.get().slots.find((slot) => slot.slot === OTHER_SLOT)?.run;
    await run(record({ progressMarks: ['a', 'b'], inputRepeated: true }));
    expect(runOf()).toMatchObject({ progressMarks: ['a', 'b'], inputRepeated: true });
    await run(record({ rounds: 4 }));
    expect(runOf()).toMatchObject({ rounds: 4, progressMarks: ['a', 'b'], inputRepeated: true });
    await run(record({ progressMarks: ['a', 'b', 'c'], inputRepeated: false }));
    expect(runOf()).toMatchObject({ progressMarks: ['a', 'b', 'c'], inputRepeated: false });
    const before = c.cell.get();
    await run(requestContextOf(c, 'nobody', signal).record({ progressMarks: ['z'] }));
    expect(c.cell.get().slots).toStrictEqual(before.slots);
  });

  it('[ADWH-03] with width 1 two slots that prepare together never run two heavy commands at once (valid)', async () => {
    const { c } = contextOf();
    const probe = overlapExec();
    const wired = { ...c, deps: { ...c.deps, exec: probe.exec } };
    const results = await Promise.all([
      run(
        prepareExec(
          wired,
          SAMPLE_SLOT,
          SAMPLE_ISSUE,
        )({ command: 'pnpm', args: ['a'], timeout: 1000 }),
      ),
      run(
        prepareExec(
          wired,
          OTHER_SLOT,
          OTHER_ISSUE,
        )({ command: 'pnpm', args: ['b'], timeout: 1000 }),
      ),
      run(
        requestContextOf(wired, 'third', { aborted: false }).exec({
          command: 'pnpm',
          args: ['c'],
          timeout: 1000,
        }),
      ),
    ]);
    expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'ok', 'ok']);
    expect(probe.done()).toBe(3);
    expect(probe.peak()).toBe(1);
  });

  it('[ADWH-04] a waiting command whose run is aborted is dropped with the heavy queue error and never runs (invalid)', async () => {
    const { c } = contextOf();
    const probe = overlapExec();
    const wired = { ...c, deps: { ...c.deps, exec: probe.exec } };
    const signal = { aborted: false };
    const first = run(
      prepareExec(
        wired,
        SAMPLE_SLOT,
        SAMPLE_ISSUE,
      )({ command: 'pnpm', args: ['a'], timeout: 1000 }),
    );
    const second = run(
      prepareContextOf(wired, {
        claimed: sampleClaimed({ slot: OTHER_SLOT }),
        base: BASE,
        signal,
      }).exec({
        command: 'pnpm',
        args: ['b'],
        timeout: 1000,
        abort: signal,
      }),
    );
    signal.aborted = true;
    const dropped = await second;
    expect((await first).kind).toBe('ok');
    expect(dropped.kind).toBe('failure');
    expect(dropped.kind === 'failure' ? dropped.error : undefined).toStrictEqual(
      new ExecError({ message: DROPPED_TEXT, command: ['pnpm', 'b'], reason: 'failed' }),
    );
    expect(probe.done()).toBe(1);
  });

  it('[ADWH-05] a lane folder that cannot be used lets the command run without a lane (exceptional)', async () => {
    const { c, base } = contextOf();
    const broken: HeavyLanes = {
      take: () => async () =>
        Promise.resolve(
          err(new StateError({ message: 'no folder', file: 'lane-0.json', problems: ['denied'] })),
        ),
    };
    const wired = { ...c, heavy: heavyOf(base, broken) };
    const result = await run(
      prepareExec(
        wired,
        SAMPLE_SLOT,
        SAMPLE_ISSUE,
      )({ command: 'pnpm', args: ['a'], timeout: 1000 }),
    );
    expect(result.kind).toBe('ok');
  });

  it('[ADWH-07] a heavy command of the prepare context and of the request context adds its queue wait to the timing of the slot (valid)', async () => {
    const wired = await waitedContext([
      { waitMs: 4200, runMs: 5000 },
      { waitMs: 4200, runMs: 0 },
    ]);
    await run(prepareExec(wired, SAMPLE_SLOT, SAMPLE_ISSUE)(INSTALL));
    await run(requestContextOf(wired, SAMPLE_SLOT, { aborted: false }).exec(INSTALL));
    expect(wired.cell.get().slots[0]?.run?.timing?.heavyWaitMs).toBe(8400);
  });

  it('[ADWH-19] prepare jobs and requests of one run that wait at the same time count that time once in the timing of the slot (valid)', async () => {
    const wired = await waitedContext([
      { waitMs: 10_000, runMs: 5000 },
      { waitMs: 10_000, runMs: 5000 },
      { waitMs: 10_000, runMs: 0 },
    ]);
    await Promise.all([
      run(prepareExec(wired, SAMPLE_SLOT, SAMPLE_ISSUE)(INSTALL)),
      run(prepareExec(wired, SAMPLE_SLOT, SAMPLE_ISSUE)(INSTALL)),
    ]);
    await run(requestContextOf(wired, SAMPLE_SLOT, { aborted: false }).exec(INSTALL));
    expect(wired.cell.get().slots[0]?.run?.timing?.heavyWaitMs).toBe(15_000);
  });

  it('[ADWH-08] a wait of a slot whose run has no timing, or of a slot with no run, changes nothing and does not fail the command (exceptional)', async () => {
    const { c } = contextOf();
    const waiting: HeavyQueue = {
      waitingSince: () => undefined,
      run: <A, E>(
        _request: HeavyRequest,
        _cancelled: () => boolean,
        work: Op<A, E>,
      ): Op<Queued<A>, E> =>
        op<{ errors: E }>('waiting-queue')(async (ctx): Promise<Queued<A>> => {
          const value = await ctx.use(work);
          return { kind: 'ran', value, waitMs: 4200, runMs: 0 };
        }),
    };
    const wired = { ...c, heavy: waiting };
    const input: ExecInput = { command: 'pnpm', args: ['install'], timeout: 1000 };
    const before = wired.cell.get();
    const result = await run(prepareExec(wired, SAMPLE_SLOT, SAMPLE_ISSUE)(input));
    const nobody = await run(requestContextOf(wired, 'nobody', { aborted: false }).exec(input));
    expect(result.kind).toBe('ok');
    expect(nobody.kind).toBe('ok');
    expect(wired.cell.get().slots).toStrictEqual(before.slots);
  });

  it('[ADWH-06] the loop builds the queue from the heavy queue config, the lanes of the caller, the pid and the runner home of the host (valid)', async () => {
    const base = testDeps();
    const widths: (readonly [number, string])[] = [];
    const holders: LaneHolder[] = [];
    const lanes = (width: number, group: LaneGroup): HeavyLanes => {
      widths.push([width, group]);
      const inner = memoryLanes(width);
      return {
        take: (holder) => {
          holders.push(holder);
          return inner.take(holder);
        },
      };
    };
    const queue = heavyQueueOf(
      {
        ...base.plan.config,
        heavyQueue: {
          width: 3,
          shortWidth: 2,
          longGates: ['preflight'],
          slowWaitMinutes: 4,
          loadLimit: 0,
          staggerSeconds: 0,
        },
      },
      { ...base.deps, lanes, env: { [HOME_VARIABLE]: '/runner-home' } },
    );
    const request = {
      kind: 'gate',
      slot: 'one',
      issue: 5,
      label: 'x.log',
      gate: 'preflight',
    } as const;
    const queued = await run(queue.run(request, () => false, valueOp('ran')));
    expect(widths).toStrictEqual([
      [3, 'long'],
      [2, 'short'],
    ]);
    expect(queued.kind === 'ok' ? queued.value.kind : 'none').toBe('ran');
    expect(
      holders.map((holder) => [holder.pid, holder.home, holder.slot, holder.issue]),
    ).toStrictEqual([[base.deps.host.pid, '/runner-home', 'one', 5]]);
  });
  it('[ADWH-15] a prepareWidth above 0 asks the caller for prepare lanes of that width, and a width of 0 or no key asks for none (valid, invalid)', () => {
    const base = testDeps();
    const groupsOf = (patch: { readonly prepareWidth?: number }): readonly string[] => {
      const asked: string[] = [];
      const lanes = (width: number, group: LaneGroup): HeavyLanes => {
        asked.push(`${group} ${String(width)}`);
        return memoryLanes(width);
      };
      const heavy = { ...base.plan.config.heavyQueue, width: 2, shortWidth: 4, ...patch };
      heavyQueueOf({ ...base.plan.config, heavyQueue: heavy }, { ...base.deps, lanes });
      return asked;
    };
    expect(groupsOf({ prepareWidth: 3 })).toStrictEqual(['long 2', 'short 4', 'prepare 3']);
    expect(groupsOf({ prepareWidth: 0 })).toStrictEqual(['long 2', 'short 4']);
    expect(groupsOf({})).toStrictEqual(['long 2', 'short 4']);
  });

  it('[ADWH-16] shortByCores asks the caller for a short lane of each core, and a host with no cores and no key keep the shortWidth (valid, invalid)', () => {
    const base = testDeps();
    const shortOf = (cores: number | undefined, byCores: boolean): number | undefined => {
      const asked = new Map<LaneGroup, number>();
      const lanes = (width: number, group: LaneGroup): HeavyLanes => {
        asked.set(group, width);
        return memoryLanes(width);
      };
      const widths = {
        ...base.plan.config.heavyQueue,
        shortWidth: 5,
        ...(byCores ? { shortByCores: { loadPerCore: 1.5, minFreeMemoryPercent: 10 } } : {}),
      };
      const host = { ...base.deps.host, ...(cores === undefined ? {} : { cores }) };
      heavyQueueOf({ ...base.plan.config, heavyQueue: widths }, { ...base.deps, lanes, host });
      return asked.get('short');
    };
    expect(shortOf(16, true)).toBe(16);
    expect(shortOf(2, true)).toBe(5);
    expect(shortOf(undefined, true)).toBe(5);
    expect(shortOf(16, false)).toBe(5);
  });

  it('[ADWH-18] cpuTarget asks the caller for its most lanes in each group, and a host that cannot tell its CPU time keeps the fixed widths (valid, invalid)', () => {
    const base = testDeps();
    const askedOf = (canTell: boolean): readonly string[] => {
      const asked: string[] = [];
      const lanes = (width: number, group: LaneGroup): HeavyLanes => {
        asked.push(`${group} ${String(width)}`);
        return memoryLanes(width);
      };
      const heavy = {
        ...base.plan.config.heavyQueue,
        width: 2,
        shortWidth: 4,
        prepareWidth: 3,
        cpuTarget: { ...DEFAULT_CPU_TARGET, maxLanes: 24 },
        backgroundAgeSeconds: 600,
      };
      const cpuTimes = { cpuTimes: () => ({ busy: 0, total: 0 }) };
      const host = { ...base.deps.host, cores: 16, ...(canTell ? cpuTimes : {}) };
      heavyQueueOf({ ...base.plan.config, heavyQueue: heavy }, { ...base.deps, lanes, host });
      return asked;
    };
    expect(askedOf(true)).toStrictEqual(['long 24', 'short 24', 'prepare 24']);
    expect(askedOf(false)).toStrictEqual(['long 2', 'short 4', 'prepare 3']);
  });

  it('[ADWH-31] sharedLook gives the waiting jobs one timer and upkeepLane gives an upkeep job a prepare lane, and with no key both stay as before (valid, invalid)', async () => {
    for (const [keys, timers, prepares] of [
      [{ sharedLook: true, upkeepLane: 'prepare' }, 1, 1],
      [{}, 3, 0],
    ] as const) {
      const base = testDeps();
      const clock = fakeClock();
      const heavy = { ...base.plan.config.heavyQueue, shortWidth: 1, prepareWidth: 1, ...keys };
      const lanes = (width: number): HeavyLanes => memoryLanes(width);
      const queue = heavyQueueOf(
        { ...base.plan.config, heavyQueue: heavy },
        { ...base.deps, clock, lanes },
      );
      const stay = Promise.withResolvers<undefined>();
      const ask = async (slot: string, kind: 'request' | 'upkeep') =>
        run(
          queue.run(
            { kind, slot, issue: 1, label: 'x' },
            () => false,
            op('stays')(async () => stay.promise),
          ),
        );
      const first = ask('busy', 'request');
      await clock.advance(0);
      const looks = (): number => clock.pending().filter(Number.isFinite).length;
      const atStart = looks();
      const others = ['a', 'b', 'c'].map(async (slot) => ask(slot, 'request'));
      await clock.advance(0);
      expect(looks() - atStart).toBe(timers);
      const upkeep = ask('up', 'upkeep');
      await clock.advance(0);
      const depths = queue.depths?.() ?? [];
      expect(depths.find(({ group }) => group === 'prepare')?.running).toBe(prepares);
      stay.resolve(undefined);
      for (let polls = 0; polls < 12; polls += 1) await clock.advance(500);
      await Promise.all([first, ...others, upkeep]);
    }
  });

  it('[ADWH-17] with parallelRuns two commands of one answer run at the same time, and with no key one after the other (valid, invalid)', async () => {
    for (const [parallelRuns, peak] of [
      [true, 2],
      [false, 1],
    ] as const) {
      const { c } = contextOf({ width: 2 });
      const overlap = overlapExec();
      const orderSpeed = { nextQuestionCacheMs: 0, upfrontScratch: true, parallelRuns };
      const plan = { ...c.plan, config: { ...c.plan.config, orderSpeed } };
      const wired = { ...c, plan, deps: { ...c.deps, exec: overlap.exec } };
      const { exec } = requestContextOf(wired, SAMPLE_SLOT, { aborted: false });
      const ask = async () => run(exec({ command: 'pnpm', args: ['nx'], timeout: 1000 }));
      await Promise.all([ask(), ask()]);
      expect(overlap.peak()).toBe(peak);
    }
  });

  it('[ADWH-09] the queue of the loop gives the gates of the config list their own lane group: a prepare job and a short gate start beside a running preflight at once (valid)', async () => {
    const base = testDeps();
    const config = {
      ...base.plan.config,
      heavyQueue: { ...base.plan.config.heavyQueue, shortWidth: 2 },
    };
    const clock = fakeClock({ now: 1_000, sleep: 'virtual' });
    const queue = heavyQueueOf(config, {
      ...base.deps,
      clock,
      lanes: memoryLanes,
      env: {},
    });
    const order: string[] = [];
    const release = Promise.withResolvers<null>();
    const started = Promise.withResolvers<null>();
    const held = op('gate')(async () => {
      order.push('gate-start');
      started.resolve(null);
      await release.promise;
      order.push('gate-end');
      return 'gate';
    });
    const quick = (name: string): Op<string> =>
      op(name)(async () => {
        order.push(`${name}-start`);
        await Promise.resolve();
        order.push(`${name}-end`);
        return name;
      });
    const gate = run(
      queue.run(
        { kind: 'gate', slot: 'one', issue: 5, label: 'g', gate: 'preflight' },
        () => false,
        held,
      ),
    );
    await started.promise;
    const [prepare, short] = await Promise.all([
      run(
        queue.run(
          { kind: 'prepare', slot: 'two', issue: 6, label: 'p1' },
          () => false,
          quick('p1'),
        ),
      ),
      run(
        queue.run(
          { kind: 'gate', slot: 'three', issue: 7, label: 'v', gate: 'vocabulary' },
          () => false,
          quick('v'),
        ),
      ),
    ]);
    const waits = [prepare, short].map((done) =>
      done.kind === 'ok' && done.value.kind === 'ran' ? done.value.waitMs : -1,
    );
    expect(waits).toStrictEqual([0, 0]);
    expect(order.toSorted()).toStrictEqual([
      'gate-start',
      'p1-end',
      'p1-start',
      'v-end',
      'v-start',
    ]);
    release.resolve(null);
    expect((await gate).kind).toBe('ok');
    expect(order.at(-1)).toBe('gate-end');
  });

  it('[ADWH-10] the queue of the loop gets the load reader of the host, the load limit and the stagger of the config in milliseconds: a second preflight is held by the load, and by the stagger when the host has no load reader (valid, exceptional)', async () => {
    const base = testDeps();
    const config = (loadLimit: number, staggerSeconds: number) => ({
      ...base.plan.config,
      heavyQueue: {
        ...base.plan.config.heavyQueue,
        width: 2,
        loadLimit,
        staggerSeconds,
      },
    });
    const gateOf = (slot: string): HeavyRequest => ({
      kind: 'gate',
      slot,
      issue: 5,
      label: `${slot}.log`,
      gate: 'preflight',
    });
    const held = async (
      load: (() => number) | undefined,
      loadLimit: number,
      staggerSeconds: number,
    ): Promise<readonly unknown[]> => {
      const log = fakeLog();
      const clock = fakeClock({ now: 1_000, sleep: 'virtual' });
      const queue = heavyQueueOf(config(loadLimit, staggerSeconds), {
        ...base.deps,
        clock,
        log,
        lanes: memoryLanes,
        env: {},
        host: { ...base.deps.host, ...(load === undefined ? {} : { load }) },
      });
      const release = Promise.withResolvers<null>();
      const blocker = op('blocker')(async () => {
        await release.promise;
        return 'a';
      });
      const first = run(queue.run(gateOf('one'), () => false, blocker));
      await clock.advance(0);
      const second = run(queue.run(gateOf('two'), () => false, valueOp('b')));
      await clock.advance(0);
      const events = log.events
        .filter((event) => event.event === 'heavy-held')
        .map(({ detail }) => ({
          label: detail?.['label'],
          why: detail?.['why'],
          load: detail?.['load'],
        }));
      release.resolve(null);
      await clock.advance(5_000);
      await Promise.all([first, second]);
      return events;
    };
    expect(await held(() => 0.9, 0.5, 0)).toStrictEqual([
      { label: 'two.log', why: 'load', load: 0.9 },
    ]);
    expect(await held(() => 0.1, 0.5, 3)).toStrictEqual([
      { label: 'two.log', why: 'stagger', load: 0.1 },
    ]);
    expect(await held(undefined, 0.5, 3)).toStrictEqual([
      { label: 'two.log', why: 'stagger', load: 0 },
    ]);
    expect(await held(() => 0.9, 0, 0)).toStrictEqual([]);
  });
});
