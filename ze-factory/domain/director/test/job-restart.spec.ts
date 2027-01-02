import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op, Result, Task } from '@better-effect/kernel';
import type { JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import {
  LEASE_REF,
  SAMPLE_JOBS,
  inMinutes,
  jobNode,
  jobSlot,
  seamRig,
  seedLease,
  value,
} from '@better-effect/zf-jobs/testkit';
import type { JobWorld } from '@better-effect/zf-jobs/testkit';
import {
  DEFAULT_TUNING,
  MINUTE_MS,
  RETRY_START_EVERY_MS,
  holdPolicyOf,
  isoOf,
  startedHold,
  valueOp,
} from '@better-effect/zf-model';
import type {
  Answer,
  HoldCause,
  DirectorState,
  HoldRecord,
  HoldScope,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import {
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  fakeTracker,
  sampleKnowledge,
  sampleAnswer,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext } from '../src/loop-context.ts';
import { ownProbe } from '../src/hold-inspections.ts';
import { probeAll } from '../src/hold-scheduling.ts';
import { launchWork } from '../src/loop-work.ts';
import type { Steps, StopSignal } from '../src/steps.ts';
import { tickJobsOf } from '../src/wiring-jobs.ts';
import { testDeps } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const SLOT = 'mbp-sweep';
const WORKER = 'mbp-worker-1';
const SCREEN_CAUSES = ['blocked-dialog', 'start-screen', 'esc-withheld'] as const;
const SLOW_START_MS = RETRY_START_EVERY_MS + 2 * MINUTE_MS;
const SUMMARY: PassPlan = Object.freeze({ kind: 'done', summary: 'closed 3' });
const DIALOG = [
  'Some tool wants to run a command',
  'Do you want to proceed?',
  '❯ 1. Yes',
  '  2. No',
].join('\n');

function parkOf(cause: HoldCause, scope: HoldScope = `slot:${SLOT}`): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'seed',
    now: SAMPLE_TIME,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(SAMPLE_TIME - MINUTE_MS) };
}

function jobIn(state: SlotRecord['session']['state'], patch: Partial<SlotRecord> = {}): SlotRecord {
  return jobSlot('sweep', 'mbp', {
    session: { state, clearedAt: null, startedIn: 'server-1', lastTryAt: null },
    ...patch,
  });
}

function codeJobIn(
  state: SlotRecord['session']['state'],
  patch: Partial<SlotRecord> = {},
): SlotRecord {
  return jobIn(state, {
    harness: 'code',
    model: 'none',
    vendor: 'code',
    terminal: null,
    ...patch,
  });
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

interface Recovery {
  readonly slot: SlotRecord;
  readonly holds?: readonly HoldRecord[];
  readonly plugins?: readonly JobPlugin[];
  readonly screen?: { readonly status: 'idle' | 'blocked'; readonly text: string };
  readonly plan?: Parameters<typeof build>[3];
  readonly startsAfterMs?: number | 'never';
}

function recovery(input: Recovery) {
  const { slot, holds = [], startsAfterMs = 0 } = input;
  const screen = input.screen ?? { status: 'idle' as const, text: '$ ' };
  const tries: { readonly slot: string; readonly at: number }[] = [];
  const jobs: { tick: Steps['tickJobs'] } = { tick: quietSteps().tickJobs };
  const retryStart: Steps['retryStart'] = (asked) => {
    tries.push({ slot: asked.slot, at: parts.clock.now() });
    if (startsAfterMs === 'never') return done({ start: 'not-started', why: 'still down' });
    return op<{ errors: StateError }>('test-retry-start')(async (task) => {
      if (startsAfterMs > 0) await parts.clock.sleep(startsAfterMs, { signal: task.signal });
      await task.use(
        patchSlot(parts.cell, asked.slot, (record) => ({
          ...record,
          session: { ...record.session, state: 'cleared' },
        })),
      );
      return { start: 'ready' as const };
    });
  };
  const parts = build(
    { retryStart, tickJobs: (asked) => jobs.tick(asked) },
    sampleState({ slots: [slot], holds }),
    [{ name: SLOT, slot: SLOT, kind: 'claude', status: screen.status, screen: screen.text }],
    input.plan,
  );
  const world: JobWorld = {
    clock: parts.clock,
    tracker: fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo', sweepLog: SAMPLE_SWEEP_LOG },
      parts.clock,
    ),
    openLog: { number: SAMPLE_SWEEP_LOG },
  };
  const made = jobNode(world, slot);
  const node = { ...made, cell: parts.cell, ports: { ...made.ports, state: parts.cell } };
  const rig = seamRig(node, { plugins: input.plugins ?? SAMPLE_JOBS });
  jobs.tick = tickJobsOf(rig.ports, rig.memory);
  const tried = (): readonly string[] => tries.map((each) => each.slot);
  const sent = (): readonly string[] => rig.sim.sends.map((each) => each.slot);
  const session = (): string | undefined => parts.cell.get().slots[0]?.session.state;
  const passes = () =>
    node.log.events
      .filter((each) => each.event === 'pass-ended')
      .map(({ detail }) => ({
        outcome: detail?.['outcome'],
        cause: detail?.['cause'],
        summary: detail?.['summary'],
      }));
  return { parts, world, driven: drive(parts), tries, tried, sent, session, passes };
}

function scheduled(
  slot: SlotRecord,
  holds: readonly HoldRecord[] = [],
  hold: DirectorState['hold'] = null,
) {
  const base = testDeps({ state: sampleState({ slots: [slot], holds, hold }) });
  const tried: unknown[] = [];
  const steps: Steps = {
    ...quietSteps(),
    retryStart: (asked) => {
      tried.push(asked);
      return done({ start: 'not-started', why: 'still down' });
    },
  };
  const context: LoopContext = {
    deps: { ...base.deps, steps: () => steps },
    plan: base.plan,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps,
  };
  const memory = newMemory();
  memory.coreID = 'server-7';
  const queued: Op<void, StateError>[] = [];
  const running: Task<void, never> = {
    done: Promise.withResolvers<Result<void, never>>().promise,
    abort: () => undefined,
  };
  memory.start = (key, step) => {
    queued.push(step);
    memory.tasks.set(key, running);
  };
  const launch = (): number => {
    launchWork(context, memory);
    return queued.length;
  };
  const runLast = async (): Promise<void> => {
    const step = queued.at(-1);
    if (step === undefined) return panic(new Error('no task was scheduled'));
    await value(step);
    memory.tasks.delete(slot.slot);
  };
  return { base, context, memory, queued, tried, launch, runLast };
}

const CODE_LINE: Answer['jobs'][number] = {
  job: 'sweep',
  harness: 'code',
  model: 'none',
  everyMinutes: 7,
};

async function probeJob(
  slot: SlotRecord,
  line: Answer['jobs'][number],
  jobs: readonly string[] = ['sweep'],
) {
  const hold = parkOf('blocked-dialog');
  const { context, memory } = scheduled(slot, [hold]);
  const active: LoopContext = {
    ...context,
    core: testDeps({
      terminals: [{ name: SLOT, slot: SLOT, kind: 'claude', status: 'idle', screen: '$ ' }],
    }).core,
    plan: { ...context.plan, answer: sampleAnswer({ jobs: [line] }), jobs },
  };
  const result = await value(ownProbe(active, memory, hold, SAMPLE_TIME));
  return { result, slots: context.cell.get().slots };
}

const PROBED = [...SCREEN_CAUSES, 'harness-left-out', 'harness-no-exit', 'job-passes'] as const;
const TOLD: readonly string[] = ['slot-unparked', 'hold-lifted', 'hold-probe', 'terminal-left'];

function laterPark(cause: HoldCause): HoldRecord {
  const since = isoOf(SAMPLE_TIME + MINUTE_MS);
  return { ...parkOf(cause), since, nextProbeAt: isoOf(SAMPLE_TIME + 30 * MINUTE_MS) };
}

async function probeMoved(input: {
  readonly cause: HoldCause;
  readonly moved: (hold: HoldRecord) => readonly HoldRecord[];
  readonly screen?: string;
}) {
  const hold = parkOf(input.cause);
  const due = input.cause === 'job-passes' ? [parkOf('tracker-down', 'runner'), hold] : [hold];
  const { base, context, memory } = scheduled(jobIn('needs-person'), due);
  const { cell, deps, plan, steps } = context;
  const move = async (): Promise<void> => {
    await value(cell.update((state) => ({ ...state, holds: input.moved(hold) })));
  };
  const { core } = testDeps({
    terminals: [
      { name: SLOT, slot: SLOT, kind: 'claude', status: 'idle', screen: input.screen ?? '$ ' },
    ],
  });
  const active: LoopContext = {
    ...context,
    deps: {
      ...deps,
      harnesses: deps.harnesses.map((each) => ({
        ...each,
        auth: {
          ...each.auth,
          loginKind: () => async (given, ctx) => {
            await move();
            return each.auth.loginKind()(given, ctx);
          },
        },
      })),
    },
    core: {
      ...core,
      read: (name) => async (given, ctx) => {
        await move();
        return core.read(name)(given, ctx);
      },
    },
    plan: { ...plan, answer: sampleAnswer({ jobs: [CODE_LINE] }), jobs: ['sweep'] },
    steps: {
      ...steps,
      endSession: () => async (given, ctx) => {
        await move();
        return done('ended' as const)(given, ctx);
      },
      probeHold: () => async (given, ctx) => {
        await move();
        return done({ kind: 'passed' } as const)(given, ctx);
      },
    },
  };
  await value(probeAll(active, memory, due, [], SAMPLE_TIME));
  const { holds, slots } = cell.get();
  const told = base.log.events.map(({ event }) => event).filter((event) => TOLD.includes(event));
  return { holds, slots, told };
}

describe('job recovery after a lifted hold', () => {
  it('[ADJRS-01] a job whose dialog is gone gets one slow start and then one pass, for each screen cause (valid)', async () => {
    for (const cause of SCREEN_CAUSES) {
      const bench = recovery({
        slot: jobIn('needs-person'),
        holds: [parkOf(cause)],
        startsAfterMs: SLOW_START_MS,
      });
      expect(await bench.driven.until(() => bench.tries.length === 1, 8)).toBe(true);
      const early = bench.parts.clock.now() + RETRY_START_EVERY_MS + MINUTE_MS;
      await bench.driven.until(() => bench.parts.clock.now() >= early, 30);
      expect({ tried: bench.tried(), sent: bench.sent() }).toStrictEqual({
        tried: [SLOT],
        sent: [],
      });
      expect(await bench.driven.until(() => bench.sent().length > 0, 12)).toBe(true);
      expect({ tried: bench.tried(), sent: bench.sent() }).toStrictEqual({
        tried: [SLOT],
        sent: [SLOT],
      });
      await stopped(bench.driven);
    }
  });

  it('[ADJRS-02] a code job clears with no session start and its due pass completes, for each screen cause (valid)', async () => {
    for (const cause of SCREEN_CAUSES) {
      const bench = recovery({
        slot: codeJobIn('needs-person'),
        holds: [parkOf(cause)],
        plugins: [{ name: 'sweep', fallbackMinutes: 7, prepare: () => valueOp(SUMMARY) }],
      });
      expect(await bench.driven.until(() => bench.passes().length > 0, 8)).toBe(true);
      expect({
        passes: bench.passes(),
        session: bench.session(),
        holds: holdsOf(bench.parts.cell.get()),
        tried: bench.tried(),
        sent: bench.sent(),
      }).toStrictEqual({
        passes: [{ outcome: 'completed', cause: null, summary: 'closed 3' }],
        session: 'cleared',
        holds: [],
        tried: [],
        sent: [],
      });
      await stopped(bench.driven);
    }
  });

  it('[ADJRS-03] a job that was left out for its login starts again once the login is back (valid)', async () => {
    const bench = recovery({ slot: jobIn('needs-person'), holds: [parkOf('harness-left-out')] });
    expect(await bench.driven.until(() => bench.sent().length > 0, 8)).toBe(true);
    expect({ tried: bench.tried(), sent: bench.sent() }).toStrictEqual({
      tried: [SLOT],
      sent: [SLOT],
    });
    await stopped(bench.driven);
  });

  it('[ADJRS-04] a leased job whose start fails is tried again exactly one retry interval later (exceptional)', async () => {
    const leaseUntil = inMinutes(30);
    const run = sampleRun({
      state: 'job',
      issue: SAMPLE_SWEEP_LOG,
      claimRef: LEASE_REF('sweep'),
      claimCommentId: 5000,
      leaseUntil,
    });
    const slot = jobIn('not-started', { run });
    const bench = recovery({ slot, startsAfterMs: 'never' });
    seedLease(bench.world, { id: 5000, job: 'sweep', holder: slot.agentId, leaseUntil });
    expect(await bench.driven.until(() => bench.tries.length === 1, 4)).toBe(true);
    expect(await bench.driven.until(() => bench.tries.length === 2, 24)).toBe(true);
    const first = bench.tries[0]?.at ?? 0;
    expect({
      waits: bench.tries.map((each) => each.at - first),
      tried: bench.tried(),
      run: bench.parts.cell.get().slots[0]?.run?.state,
      session: bench.session(),
    }).toStrictEqual({
      waits: [0, RETRY_START_EVERY_MS],
      tried: [SLOT, SLOT],
      run: 'job',
      session: 'not-started',
    });
    await stopped(bench.driven);
  });

  it('[ADJRS-05] the retry interval is inclusive, and a start that still runs blocks the next one (valid, invalid)', async () => {
    const bench = scheduled(jobIn('not-started'));
    expect(bench.launch()).toBe(1);
    await bench.runLast();
    expect(bench.tried).toStrictEqual([{ slot: SLOT, coreId: 'server-7' }]);
    await bench.base.clock.advance(RETRY_START_EVERY_MS - 1);
    expect(bench.launch()).toBe(1);
    await bench.base.clock.advance(1);
    expect(bench.launch()).toBe(2);
    await bench.base.clock.advance(RETRY_START_EVERY_MS + 1);
    expect(bench.launch()).toBe(2);
    await bench.runLast();
    expect(bench.launch()).toBe(3);
  });

  it('[ADJRS-06] a hold of the vendor or of the harness stops the start and uses no try, and an unrelated hold does not (invalid, valid)', async () => {
    const slot = jobIn('not-started', { vendor: 'anthropic' });
    const unrelated = parkOf('provider-limited', 'vendor:openai');
    const blocking = [
      parkOf('provider-limited', 'vendor:anthropic'),
      parkOf('harness-screen', 'vendor:claude'),
    ];
    for (const hold of blocking) {
      const bench = scheduled(slot, [unrelated, hold]);
      expect({ tasks: bench.launch(), tries: bench.memory.lastTry.size }).toStrictEqual({
        tasks: 0,
        tries: 0,
      });
      await value(bench.base.cell.update((state) => ({ ...state, holds: [unrelated] })));
      expect(bench.launch()).toBe(1);
    }
  });

  it('[ADJRS-07] [regression] a drain, an immediate stop and a persisted stop start no job session (invalid)', () => {
    const drain: StopSignal = { kind: 'drain', by: 'sigint', reason: 'drain', why: 'first signal' };
    const now: StopSignal = { kind: 'now', by: 'sigint', reason: 'now', why: 'second signal' };
    const signalled = [drain, now].map((signal) => {
      const bench = scheduled(jobIn('not-started'));
      bench.memory.signal = signal;
      return { tasks: bench.launch(), tries: bench.memory.lastTry.size };
    });
    const persisted = scheduled(jobIn('not-started'), [], {
      at: isoOf(SAMPLE_TIME),
      by: 'stop-file',
    });
    expect([
      ...signalled,
      { tasks: persisted.launch(), tries: persisted.memory.lastTry.size },
    ]).toStrictEqual([
      { tasks: 0, tries: 0 },
      { tasks: 0, tries: 0 },
      { tasks: 0, tries: 0 },
    ]);
  });

  it('[ADJRS-08] [regression] a job in a pass, or whose session is not waiting for a start, gets no start (invalid)', () => {
    const phases = ['claimed', 'ordered', 'launched', 'running', 'finishing'] as const;
    const sessions = ['used', 'cleared', 'ready', 'needs-person'] as const;
    const slots = [
      ...phases.map((phase) => jobIn('not-started', { phase })),
      ...sessions.map((state) => jobIn(state)),
    ];
    expect(slots.map((slot) => scheduled(slot).launch())).toStrictEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it('[ADJRS-09] [regression] a job whose screen still shows a dialog stays parked and gets no start (invalid)', async () => {
    const bench = recovery({
      slot: jobIn('needs-person'),
      holds: [parkOf('blocked-dialog')],
      screen: { status: 'blocked', text: DIALOG },
    });
    const probed = await bench.driven.until(
      () => (holdsOf(bench.parts.cell.get())[0]?.attempt ?? 0) >= 2,
      8,
    );
    expect(probed).toBe(true);
    expect({
      tried: bench.tried(),
      sent: bench.sent(),
      session: bench.session(),
      causes: holdsOf(bench.parts.cell.get()).map((each) => each.cause),
    }).toStrictEqual({
      tried: [],
      sent: [],
      session: 'needs-person',
      causes: ['blocked-dialog'],
    });
    await stopped(bench.driven);
  });

  it('[ADJRS-10] [regression] a worker whose hold is lifted is still started again, for each cause (valid)', async () => {
    for (const cause of [...SCREEN_CAUSES, 'harness-left-out'] as const) {
      const tries: string[] = [];
      const parts = build(
        {
          retryStart: (asked) => {
            tries.push(asked.slot);
            return done({ start: 'not-started', why: 'still down' });
          },
        },
        sampleState({
          slots: [sampleSlot({ session: { ...sampleSlot().session, state: 'needs-person' } })],
          holds: [parkOf(cause, `slot:${WORKER}`)],
        }),
        [{ name: WORKER, slot: WORKER, kind: 'claude', status: 'idle', screen: '$ ' }],
      );
      const driven = drive(parts);
      expect(await driven.until(() => tries.length > 0, 8)).toBe(true);
      expect(tries).toStrictEqual([WORKER]);
      await stopped(driven);
    }
  });

  it('[ADJRS-11] [regression] a parked job, a retiring job and a job in a team change get no start (invalid)', () => {
    const parked = scheduled(jobIn('not-started'), [parkOf('blocked-dialog')]);
    const retiring = scheduled(jobIn('not-started'));
    retiring.memory.retiring = [SLOT];
    const changing = scheduled(jobIn('not-started'));
    changing.memory.reload.team.changing.add(SLOT);
    expect([parked.launch(), retiring.launch(), changing.launch()]).toStrictEqual([0, 0, 0]);
  });

  it('[ADJRS-12] a queued start checks the job again before it acts, for a real job and for a code job (valid, invalid)', async () => {
    type Bench = ReturnType<typeof scheduled>;
    const changes: readonly ((bench: Bench) => Promise<void>)[] = [
      async () => Promise.resolve(),
      async (bench) => {
        await value(
          patchSlot(bench.base.cell, SLOT, (record) => ({ ...record, phase: 'running' })),
        );
      },
      async (bench) => {
        await value(
          bench.base.cell.update((state) => ({
            ...state,
            holds: [parkOf('provider-limited', 'vendor:claude')],
          })),
        );
      },
      async (bench) => {
        bench.memory.signal = { kind: 'drain', by: 'sigint', reason: 'drain', why: 'first signal' };
        return Promise.resolve();
      },
    ];
    const tries: number[] = [];
    for (const change of changes) {
      const bench = scheduled(jobIn('not-started'));
      expect(bench.launch()).toBe(1);
      await change(bench);
      await bench.runLast();
      tries.push(bench.tried.length);
    }
    expect(tries).toStrictEqual([1, 0, 0, 0]);
    const run = sampleRun({ state: 'job', issue: SAMPLE_SWEEP_LOG, leaseUntil: inMinutes(30) });
    const code = codeJobIn('not-started', {
      run,
      runsDone: 4,
      nextPickAt: isoOf(SAMPLE_TIME + MINUTE_MS),
    });
    const cleared = scheduled(code);
    expect(cleared.launch()).toBe(1);
    await cleared.runLast();
    expect(cleared.tried).toStrictEqual([]);
    expect(cleared.base.cell.get().slots).toStrictEqual([
      { ...code, session: { ...code.session, state: 'cleared' } },
    ]);
    const moved = scheduled(code);
    expect(moved.launch()).toBe(1);
    await value(patchSlot(moved.base.cell, SLOT, (record) => ({ ...record, phase: 'running' })));
    await moved.runLast();
    expect(moved.base.cell.get().slots).toStrictEqual([{ ...code, phase: 'running' }]);
  });

  it('[ADJRS-13] [regression] a parked job that lost its model takes its next pass on code after the probe, for each cause (valid)', async () => {
    const parks = [...SCREEN_CAUSES, 'harness-left-out', 'harness-no-exit', 'job-passes'] as const;
    for (const cause of parks) {
      const bench = recovery({
        slot: jobIn('needs-person'),
        holds: [parkOf(cause)],
        plan: { answer: sampleAnswer({ jobs: [CODE_LINE] }), jobs: ['sweep'] },
        plugins: [{ name: 'sweep', fallbackMinutes: 7, prepare: () => valueOp(SUMMARY) }],
      });
      expect(await bench.driven.until(() => bench.passes().length > 0, 12), cause).toBe(true);
      const left = bench.parts.log.events
        .filter(({ event }) => event === 'terminal-left')
        .map(({ detail }) => detail);
      expect(
        { tried: bench.tried(), sent: bench.sent(), left, passes: bench.passes() },
        cause,
      ).toStrictEqual({
        tried: [],
        sent: [],
        left: [{ terminal: SLOT }],
        passes: [{ outcome: 'completed', cause: null, summary: 'closed 3' }],
      });
      expect(bench.parts.cell.get().slots[0], cause).toMatchObject({
        harness: 'code',
        vendor: 'code',
        model: 'none',
        terminal: null,
      });
      await stopped(bench.driven);
    }
  });

  it('[ADJRS-14] [regression] a job that kept its lease and lost its model is a code job after the probe (valid)', async () => {
    const run = sampleRun({
      state: 'job',
      issue: SAMPLE_SWEEP_LOG,
      claimRef: LEASE_REF('sweep'),
      claimCommentId: 5000,
      leaseUntil: inMinutes(30),
    });
    const slot = jobIn('needs-person', { run, terminal: null });
    const { result, slots } = await probeJob(slot, CODE_LINE);
    expect(result).toMatchObject({ kind: 'passed' });
    expect(slots[0]).toMatchObject({
      harness: 'code',
      terminal: null,
      session: { state: 'cleared' },
      run,
    });
  });

  it('[ADJRS-15] [regression] the probe keeps the harness of a busy job, of a run that is no job run, of a retired job and of a job with a model (invalid)', async () => {
    const model = { ...CODE_LINE, harness: 'claude', model: SAMPLE_MODEL };
    const rows = [
      { slot: jobIn('needs-person', { phase: 'running' }), line: CODE_LINE, jobs: ['sweep'] },
      { slot: jobIn('needs-person', { run: sampleRun() }), line: CODE_LINE, jobs: ['sweep'] },
      { slot: jobIn('needs-person'), line: CODE_LINE, jobs: [] },
      { slot: jobIn('needs-person'), line: model, jobs: ['sweep'] },
    ];
    for (const { slot, line, jobs } of rows) {
      const { result, slots } = await probeJob(slot, line, jobs);
      expect(result).toMatchObject({ kind: 'passed' });
      const session = { ...slot.session, state: 'not-started', clearedAt: null, startedIn: null };
      expect(slots).toStrictEqual([{ ...slot, session }]);
    }
  });

  it('[ADJRS-16] a hold that replaced the probed one during the wait stays with its slot, for each cause (invalid)', async () => {
    for (const cause of PROBED) {
      const next = laterPark(cause === 'harness-no-exit' ? 'blocked-dialog' : 'harness-no-exit');
      const after = await probeMoved({ cause, moved: () => [next] });
      expect(after, cause).toStrictEqual({
        holds: [next],
        slots: [jobIn('needs-person')],
        told: [],
      });
    }
  });

  it('[ADJRS-17] a newer hold of the same cause, a lifted hold and an added hold each end the probe with no change (invalid)', async () => {
    const cause = 'blocked-dialog';
    const newer = laterPark(cause);
    const rows: readonly Omit<Parameters<typeof probeMoved>[0], 'cause'>[] = [
      { moved: () => [newer] },
      { moved: () => [newer], screen: DIALOG },
      { moved: () => [] },
      { moved: (hold) => [hold, laterPark('harness-no-exit')] },
    ];
    for (const row of rows) {
      const after = await probeMoved({ cause, ...row });
      expect(after).toStrictEqual({
        holds: row.moved(parkOf(cause)),
        slots: [jobIn('needs-person')],
        told: [],
      });
    }
  });

  it('[ADJRS-18] [regression] a hold that only got new evidence or a new time is still the probed hold (valid)', async () => {
    const nextProbeAt = isoOf(SAMPLE_TIME + 30 * MINUTE_MS);
    const after = await probeMoved({
      cause: 'blocked-dialog',
      moved: (hold) => [{ ...hold, evidence: 'seen again', nextProbeAt }],
    });
    expect(after).toMatchObject({ holds: [], slots: [{ harness: 'code', terminal: null }] });
  });

  it('[ADJRS-19] a job whose other hold still stands keeps its harness when its job-passes hold lets a pass go (invalid)', async () => {
    const next = laterPark('blocked-dialog');
    const after = await probeMoved({ cause: 'job-passes', moved: (hold) => [hold, next] });
    expect(after).toMatchObject({
      holds: [{ cause: 'job-passes', probing: true }, next],
      slots: [{ harness: 'claude' }],
    });
  });
});
