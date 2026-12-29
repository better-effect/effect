import { describe, expect, it } from '@rstest/core';
import { err, op, panic, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import type { Result } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { CheckFailed, CoreError, DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { FinishResult, Steps, StopSignal, WatchMemory, WatchOutcome } from '../src/steps.ts';
import type { SendOutcome } from '@better-effect/zf-sessions';
import type { DirectorEnd } from '../src/loop-context.ts';
import { runDirector } from '../src/loop.ts';
import { startStateOf } from '../src/loop-start.ts';
import {
  BEAT_EVERY_MS,
  ITEM_FAILURE_WINDOW_MS,
  RETRY_START_EVERY_MS,
  TICK_MS,
  freshTiming,
  isDirectorSideCause,
} from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  sampleConfig,
  sampleOrder,
  sampleRun,
  samplePlan,
  sampleSlot,
  sampleState,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  realTables,
} from '@better-effect/zf-testkit';
import { done, quietSteps } from './support/quiet-steps.ts';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const SECOND = 'mbp-worker-2';
const TICKS = 40;
const FLUSHES = 6;

interface Driven {
  readonly parts: TestDeps;
  readonly end: () => DirectorEnd | undefined;
  readonly failure: () => string | undefined;
  readonly settled: Promise<void>;
  readonly tick: () => Promise<void>;
  readonly until: (condition: () => boolean, limit?: number) => Promise<boolean>;
}

function build(over: Partial<Steps>, state?: DirectorState): TestDeps {
  return testDeps({
    steps: { ...quietSteps(), ...over },
    texts: TEXTS,
    ...(state === undefined ? {} : { state }),
  });
}

function drive(parts: TestDeps): Driven {
  let end: DirectorEnd | undefined;
  let failure: string | undefined;
  const finished = (async (): Promise<void> => {
    const result: Result<DirectorEnd, unknown> = await run(
      runDirector(parts.plan, parts.deps),
      {},
      { clock: parts.clock },
    );
    if (result.kind === 'ok') end = result.value;
    else failure = result.kind;
  })();
  const flush = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  };
  const tick = async (): Promise<void> => {
    await flush();
    await parts.clock.advance(TICK_MS);
    await flush();
  };
  const until = async (condition: () => boolean, limit = TICKS): Promise<boolean> => {
    for (let count = 0; count < limit && !condition(); count += 1) await tick();
    return condition();
  };
  return { parts, end: () => end, failure: () => failure, settled: finished, tick, until };
}

function twoSlots(patch: Partial<SlotRecord> = {}): DirectorState {
  return sampleState({
    slots: [
      sampleSlot(patch),
      sampleSlot({ ...patch, slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
    ],
  });
}

function claimOnce(...claims: readonly Claimed[]): Steps['claimForFreeSlots'] {
  let given = false;
  return () => {
    const claimed = given ? [] : claims;
    given = true;
    return done({ claimed, idle: [], resumed: [], boardFailure: undefined, fatal: undefined });
  };
}

const WATCH_MEMORY: WatchMemory = Object.freeze({
  screen: undefined,
  screenChangedAt: 0,
  status: undefined,
  statusSince: 0,
  head: undefined,
  progressAt: 0,
  nudgedAt: undefined,
  providerSaid: undefined,
  providerSince: undefined,
  tickAt: undefined,
  missedTicks: 0,
  transcriptLines: undefined,
});

function endsOnce(): Steps['watchSlot'] {
  let ended = false;
  return () => {
    const outcome: WatchOutcome = ended
      ? { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }
      : { kind: 'turn-ended', memory: WATCH_MEMORY };
    ended = true;
    return done(outcome);
  };
}

const finished = (slot = 'mbp-worker-1'): FinishResult => ({
  kind: 'finished',
  summary: {
    slot,
    issue: 3562,
    state: 'plan',
    outcome: 'completed',
    minutes: 3,
    tokens: undefined,
  },
  runDir: '/work/effect/.git/scratch/run-1',
  fatal: undefined,
});

const running = (patch: Partial<SlotRecord> = {}): SlotRecord =>
  sampleSlot({ phase: 'running', run: sampleRun(), ...patch });

const CAP_DRAIN_TICKS = 240;

function capDrainSteps(
  signals: StopSignal[],
  drained: 'running' | 'empty' = 'running',
): Partial<Steps> {
  return {
    capsReached: () => ({ kind: 'drain', by: 'cap', reason: 'cap', why: 'max items' }),
    applyStop: (input) => {
      signals.push(input.signal);
      return done(undefined);
    },
    drain: () => done(drained),
  };
}

function stepOf(
  event: { readonly detail?: Readonly<Record<string, unknown>> } | undefined,
): string {
  const step = event?.detail?.['step'];
  return typeof step === 'string' ? step : '';
}

describe('loop', () => {
  it('[ADLP-01] a free slot is claimed, gets a beat, a work order and its order is sent', async () => {
    const parts = build({ claimForFreeSlots: claimOnce(sampleClaimed()) });
    const driven = drive(parts);
    expect(await driven.until(() => parts.steps.calls.includes('sendOrder'))).toBe(true);
    const calls = parts.steps.calls;
    const order = ['claimForFreeSlots', 'startBeat', 'prepareOrder', 'sendOrder'].map((name) =>
      calls.findIndex((call) => call === name),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].toSorted((left, right) => left - right)).toStrictEqual(order);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.reason).toBe('drain');
  });

  it('[ADLP-02] a running slot is watched and left working', async () => {
    const parts = build({}, sampleState({ slots: [running()] }));
    const driven = drive(parts);
    expect(await driven.until(() => parts.steps.calls.includes('watchSlot'))).toBe(true);
    expect(parts.steps.calls).toContain('readTelemetry');
    expect(parts.steps.calls).not.toContain('finishRun');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-03] a turn that ended is finished, freed, and counted in the ledger', async () => {
    let ledger = -1;
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: () =>
          op<{ errors: StateError }>('finish-and-free')(async (task) => {
            await task.use(
              patchSlot(parts.cell, 'mbp-worker-1', (slot) => ({
                ...slot,
                phase: 'free',
                run: null,
              })),
            );
            return finished();
          }),
        endAll: (input) => {
          ledger = input.ledger.length;
          return done({ exit: 0, lines: ['ended'] });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => parts.steps.calls.includes('finishRun'))).toBe(true);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(ledger).toBe(1);
  });

  it('[ADLP-04] a follow-up of a finish is sent to the session', async () => {
    const followUp = { kind: 'gate', runId: SAMPLE_RUN, round: 1, file: 'gate.md' } as const;
    const sent: unknown[] = [];
    const parts = build(
      {
        watchSlot: endsOnce(),
        finishRun: () => done({ kind: 'follow-up', followUp }),
        sendFollowUp: (input) => {
          sent.push(input.followUp);
          return done({ kind: 'started', beat: true });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => sent.length > 0)).toBe(true);
    expect(sent).toStrictEqual([followUp]);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-04B] a dialog that blocks a session that already runs ends the run with the model-side cause blocked-dialog-running (invalid)', async () => {
    const causes: (string | undefined)[] = [];
    const parts = build(
      {
        watchSlot: () => done({ kind: 'blocked', memory: WATCH_MEMORY }),
        answerDialog: () => done({ kind: 'failed', cause: 'blocked-dialog' }),
        finishRun: (input) => {
          causes.push(input.cause);
          return done({ kind: 'no-run' });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => causes.length > 0)).toBe(true);
    expect(causes[0]).toBe('blocked-dialog-running');
    expect(isDirectorSideCause(causes[0])).toBe(false);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-05] a result that needs input is served, then its follow-up is sent', async () => {
    const followUp = { kind: 'inputs', runId: SAMPLE_RUN, round: 1, file: 'inputs.md' } as const;
    const sent: unknown[] = [];
    const served: string[] = [];
    const parts = build(
      {
        watchSlot: endsOnce(),
        finishRun: () => done({ kind: 'needs-input', requests: [], pickPosted: false }),
        answerRequests: (input) => {
          served.push(input.slot);
          return done({
            kind: 'follow-up',
            k: followUp.round,
            path: followUp.file,
            cause: { kind: 'inputs', asked: [], files: [], failed: [], scratch: undefined },
          });
        },
        sendFollowUp: (input) => {
          sent.push(input.followUp);
          return done({ kind: 'started', beat: true });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => sent.length > 0)).toBe(true);
    expect(served).toStrictEqual(['mbp-worker-1']);
    expect(sent).toStrictEqual([followUp]);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-06] two slots that change the state in one tick keep both changes', async () => {
    const claims = [
      sampleClaimed(),
      sampleClaimed({ slot: SECOND, runId: `${SAMPLE_RUN}-2`, issue: 3563 }),
    ];
    const parts: TestDeps = build(
      {
        claimForFreeSlots: claimOnce(...claims),
        prepareOrder: (input) =>
          op<{ errors: StateError }>('prepare-and-record')(async (task) => {
            await task.use(
              patchSlot(parts.cell, input.claimed.slot, (slot) => ({
                ...slot,
                phase: 'running',
                runsDone: input.claimed.issue,
              })),
            );
            return {
              kind: 'ordered' as const,
              order: sampleOrder(),
              targetBranch: 'issue-12',
              step: 'read',
              note: undefined,
              stageSince: null,
            };
          }),
      },
      twoSlots(),
    );
    const driven = drive(parts);
    expect(
      await driven.until(() => parts.cell.get().slots.every((slot) => slot.runsDone > 0)),
    ).toBe(true);
    expect(parts.cell.get().slots.map((slot) => slot.runsDone)).toStrictEqual([3562, 3563]);
    expect(parts.files.written.at(-1)?.slots.map((slot) => slot.runsDone)).toStrictEqual([
      3562, 3563,
    ]);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-07] a slow task of one slot does not delay another slot', async () => {
    const { promise: gate, resolve: release } = Promise.withResolvers<null>();
    const sentFor: string[] = [];
    const parts: TestDeps = build(
      {
        sendOrder: (input) =>
          op<{ errors: StateError }>('slow-send')(async (task) => {
            if (input.slot === 'mbp-worker-1') await gate;
            await task.use(
              patchSlot(parts.cell, input.slot, (slot) => ({ ...slot, phase: 'running' })),
            );
            sentFor.push(input.slot);
            return { kind: 'started' as const, beat: true as const };
          }),
      },
      twoSlots({ phase: 'ordered', run: sampleRun() }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => sentFor.includes(SECOND))).toBe(true);
    expect(sentFor).toStrictEqual([SECOND]);
    release(null);
    expect(await driven.until(() => sentFor.includes('mbp-worker-1'))).toBe(true);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-08] the first signal drains: no claim is read and endAll gets the reason drain', async () => {
    const reasons: string[] = [];
    const parts = build({
      endAll: (input) => {
        reasons.push(input.reason);
        return done({ exit: 0, lines: ['ended'] });
      },
    });
    parts.signals.send('SIGINT');
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(parts.steps.calls).not.toContain('claimForFreeSlots');
    expect(parts.steps.calls).toContain('drain');
    expect(reasons).toStrictEqual(['drain']);
    expect(driven.end()?.exit).toBe(0);
  });

  it('[ADLP-09] the second signal stops now, and a report with 130 ends with 130', async () => {
    const parts = build({ stopNow: () => done({ exit: 130, live: [] }) });
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(parts.log.events.map(stepOf)).not.toContain('director-ready');
    for (const step of ['claimForFreeSlots', 'tickJobs', 'sendOrder', 'finishRun']) {
      expect(parts.steps.calls).not.toContain(step);
    }
    expect(parts.steps.calls).toContain('stopNow');
    expect(driven.end()?.exit).toBe(130);
    expect(driven.end()?.reason).toBe('now');
  });

  it('[ADLP-09A] failed recovery ends the run before readiness or admission (exceptional)', async () => {
    const parts = build({
      recoverAll: () => async () =>
        Promise.resolve(
          err(new StateError({ message: 'no state', file: 'state.json', problems: ['denied'] })),
        ),
    });
    const driven = drive(parts);
    expect(await driven.until(() => driven.failure() !== undefined)).toBe(true);
    expect(driven.failure()).toBe('failure');
    expect(parts.log.events.map(stepOf)).toContain('adoption-checked');
    expect(parts.log.events.map(stepOf)).not.toContain('director-ready');
    expect(parts.steps.calls).not.toContain('claimForFreeSlots');
  });

  it('[ADLP-10] a hold of the state stops the claims', async () => {
    const parts = build({}, sampleState({ hold: { at: '2026-12-18T09:00:00Z', by: 'sweep-log' } }));
    const driven = drive(parts);
    await driven.until(() => false, 3);
    expect(parts.steps.calls).not.toContain('claimForFreeSlots');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });

  it('[ADLP-11] a defect in a hook of the tick is named in tick-step-failed, the runs go on, and a stop still ends the runner with endAll and no error (exceptional)', async () => {
    const reasons: string[] = [];
    const parts = build(
      {
        checkBreakers: () => panic('hook defect'),
        endAll: (input) => {
          reasons.push(input.reason);
          return done({ exit: 0, lines: ['ended'] });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 4);
    const failures = parts.log.events.filter((event) => event.event === 'tick-step-failed');
    expect(failures.length).toBeGreaterThan(0);
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.reason).not.toBe('error');
    expect(reasons).toHaveLength(1);
    expect(parts.steps.calls).toContain('stopNow');
  });

  it('[ADLP-63] [regression] a defect of the recovery reaches the caller of the director as the thrown object itself (exceptional)', async () => {
    const thrown = Object.freeze({ why: 'the recovery broke' });
    let ran = 0;
    const parts = build({
      recoverAll: () => {
        ran += 1;
        return panic(thrown);
      },
    });
    const result = await run(runDirector(parts.plan, parts.deps), {}, { clock: parts.clock });
    expect(ran).toBe(1);
    expect(result.kind).toBe('defect');
    expect(result.kind === 'defect' ? result.defect : undefined).toBe(thrown);
  });

  it('[ADLP-64] [regression] an abort during the recovery reaches the caller of the director with the reason itself (exceptional)', async () => {
    const reason = Object.freeze({ why: 'the caller stopped' });
    const caller = cancellation();
    let ran = 0;
    const parts = build({
      recoverAll: () => {
        ran += 1;
        caller.abort(reason);
        return panic(reason);
      },
    });
    const result = await run(
      runDirector(parts.plan, parts.deps),
      {},
      { clock: parts.clock, signal: caller.signal },
    );
    expect(ran).toBe(1);
    expect(result.kind).toBe('aborted');
    expect(result.kind === 'aborted' ? result.reason : undefined).toBe(reason);
  });

  it('[ADLP-12] a cap drains and ends with the reason cap and exit 0', async () => {
    const reasons: string[] = [];
    const parts = build({
      capsReached: () => ({
        kind: 'drain',
        by: 'cap',
        reason: 'cap',
        why: 'max items',
        cap: { flag: 'max-items', current: 4, configured: 4 },
      }),
      endAll: (input) => {
        expect(input.cap).toEqual({ flag: 'max-items', current: 4, configured: 4 });
        reasons.push(input.reason);
        return done({ exit: 0, lines: ['ended'] });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(reasons).toStrictEqual(['cap']);
    expect(driven.end()?.exit).toBe(0);
    expect(parts.steps.calls).toContain('applyStop');
  });

  it('[ADLP-12B] a cap drain under the bound keeps waiting for the live run and logs no timeout (valid)', async () => {
    const parts = build(capDrainSteps([]), sampleState({ slots: [running()] }));
    const driven = drive(parts);
    await driven.until(() => false, CAP_DRAIN_TICKS - 8);
    expect(driven.end()).toBeUndefined();
    expect(parts.steps.calls).not.toContain('stopNow');
    expect(parts.log.events.map((event) => event.event)).not.toContain('cap-drain-timeout');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-12C] a cap drain over the bound raises the signal to now with the reason cap, prints one line, logs cap-drain-timeout and ends the runs through stopNow (valid)', async () => {
    const signals: StopSignal[] = [];
    const reasons: string[] = [];
    const parts = build(
      {
        ...capDrainSteps(signals),
        endAll: (input) => {
          reasons.push(input.reason);
          return done({ exit: 0, lines: ['ended'] });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined, CAP_DRAIN_TICKS + 8)).toBe(true);
    expect(parts.steps.calls.filter((call) => call === 'stopNow')).toHaveLength(1);
    expect(signals.map((signal) => [signal.kind, signal.reason, signal.why])).toStrictEqual([
      ['drain', 'cap', 'max items'],
      ['now', 'cap', 'the drain after the cap took longer than 60 minutes'],
    ]);
    expect(reasons).toStrictEqual(['cap']);
    expect(driven.end()?.reason).toBe('cap');
    expect(parts.log.events.filter((event) => event.event === 'cap-drain-timeout')).toStrictEqual([
      { event: 'cap-drain-timeout', detail: { minutes: 60, runs: 1 } },
    ]);
    expect(
      parts.log.lines.filter((line) => line.includes('the drain after the cap took longer')),
    ).toStrictEqual([
      'contribute  the drain after the cap took longer than 60 minutes. The runner stops the runs now. Live runs: 1.',
    ]);
  });

  it('[ADLP-12D] a drain for a signal has no bound: after two hours the runner still waits (invalid)', async () => {
    const parts = build({ drain: () => done('running') }, sampleState({ slots: [running()] }));
    parts.signals.send('SIGINT');
    const driven = drive(parts);
    await driven.until(() => false, 2 * CAP_DRAIN_TICKS + 8);
    expect(driven.end()).toBeUndefined();
    expect(parts.steps.calls).not.toContain('stopNow');
    expect(parts.log.events.map((event) => event.event)).not.toContain('cap-drain-timeout');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-12E] a drain for the once flag or the team stop has no bound either (invalid)', async () => {
    const teamStop = build(
      {
        readTeamStop: () => done('stop all'),
        stopKind: (input) => ({
          kind: 'drain',
          by: 'sweep-log',
          reason: 'drain',
          why: input.teamStop ?? '',
        }),
        drain: () => done('running'),
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(teamStop);
    await driven.until(() => false, CAP_DRAIN_TICKS + 8);
    expect(driven.end()).toBeUndefined();
    expect(teamStop.steps.calls).not.toContain('stopNow');
    teamStop.signals.send('SIGINT');
    teamStop.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-12H] a drain for a newer runner has the same bound: the runs are stopped now, the reason stays self-update so that the supervisor starts the new code, and no cap event is logged (valid)', async () => {
    const signals: StopSignal[] = [];
    const reasons: string[] = [];
    const parts = build(
      {
        ...capDrainSteps(signals),
        capsReached: () => undefined,
        selfUpdateDue: () =>
          done({ kind: 'drain', by: undefined, reason: 'self-update', why: 'a newer runner' }),
        endAll: (input) => {
          reasons.push(input.reason);
          return done({ exit: 75, lines: ['ended'] });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, CAP_DRAIN_TICKS - 8);
    expect(parts.steps.calls).not.toContain('stopNow');
    expect(await driven.until(() => driven.end() !== undefined, 16)).toBe(true);
    expect(signals.map((signal) => [signal.kind, signal.reason, signal.why])).toStrictEqual([
      ['drain', 'self-update', 'a newer runner'],
      ['now', 'self-update', 'the drain for the newer runner took longer than 60 minutes'],
    ]);
    expect(reasons).toStrictEqual(['self-update']);
    expect(driven.end()).toMatchObject({ reason: 'self-update', exit: 75 });
    expect(parts.log.events.filter((event) => event.event.endsWith('drain-timeout'))).toStrictEqual(
      [{ event: 'self-update-drain-timeout', detail: { minutes: 60, runs: 1 } }],
    );
  });

  it('[ADLP-12F] the bound is the cap-drain limit of the limits file, and a cap drain with no live run ends by itself at once (valid)', async () => {
    const short = testDeps({
      steps: { ...quietSteps(), ...capDrainSteps([], 'running') },
      texts: {
        ...TEXTS,
        [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]:
          '- `lease`: A claim lease is 30 minutes.\n- `cap-drain`: The drain after a cap waits at most 5 minutes.',
      },
      state: sampleState({ slots: [running()] }),
    });
    const driven = drive(short);
    expect(await driven.until(() => driven.end() !== undefined, 40)).toBe(true);
    expect(short.log.events.filter((event) => event.event === 'cap-drain-timeout')).toStrictEqual([
      { event: 'cap-drain-timeout', detail: { minutes: 5, runs: 1 } },
    ]);
    const idle = build({
      capsReached: () => ({ kind: 'drain', by: 'cap', reason: 'cap', why: 'max items' }),
    });
    const quick = drive(idle);
    expect(await quick.until(() => quick.end() !== undefined)).toBe(true);
    expect(idle.steps.calls).not.toContain('stopNow');
    expect(idle.log.events.map((event) => event.event)).not.toContain('cap-drain-timeout');
  });

  it('[ADLP-12G] a clock that fails during the cap drain is named in tick-step-failed and the loop goes on, and a stopNow that fails at the bound is tried again at the next tick until it works (exceptional)', async () => {
    const broken = build(capDrainSteps([]), sampleState({ slots: [running()] }));
    let fail = false;
    const clock = {
      now: (): number => {
        if (fail) return panic(new Error('the clock broke'));
        return broken.clock.now();
      },
      sleep: async (ms: number, options?: Parameters<typeof broken.clock.sleep>[1]) =>
        broken.clock.sleep(ms, options),
    };
    const deps = { ...broken.deps, clock };
    const driven = drive({ ...broken, deps });
    await driven.until(() => false, 8);
    fail = true;
    await driven.until(() => false, 4);
    expect(driven.end()).toBeUndefined();
    const failures = broken.log.events.filter((event) => event.event === 'tick-step-failed');
    expect(failures.length).toBeGreaterThan(0);
    expect(stepOf(failures[0])).toContain('the clock broke');
    fail = false;
    broken.signals.send('SIGINT');
    broken.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined, 8);

    let refuse = true;
    const failing = build(
      {
        ...capDrainSteps([]),
        stopNow: () =>
          refuse
            ? async () =>
                Promise.resolve(
                  err(
                    new StateError({
                      message: 'no state',
                      file: 'state.json',
                      problems: ['denied'],
                    }),
                  ),
                )
            : done({ live: [], exit: undefined }),
      },
      sampleState({ slots: [running()] }),
    );
    const second = drive(failing);
    await second.until(
      () => failing.log.events.some((event) => event.event === 'cap-drain-timeout'),
      CAP_DRAIN_TICKS + 8,
    );
    await second.until(() => false, 4);
    expect(second.end()).toBeUndefined();
    expect(failing.log.events.map((event) => event.event)).toContain('tick-step-failed');
    refuse = false;
    expect(await second.until(() => second.end() !== undefined, 12)).toBe(true);
    expect(second.end()?.reason).not.toBe('error');
  });

  it('[ADLP-13] a retiring slot is named in the exclude list of the claim', async () => {
    const excluded: (readonly string[])[] = [];
    const base = quietSteps();
    const parts = build({
      ensureSlots: (input) =>
        op<{ errors: CheckFailed | CoreError | StateError }>('ensure-retiring')(async (task) => {
          const report = await task.use(base.ensureSlots(input));
          return { ...report, retiring: ['mbp-worker-1'] };
        }),
      claimForFreeSlots: (input) => {
        excluded.push(input.exclude);
        return done({
          claimed: [],
          idle: [],
          resumed: [],
          boardFailure: undefined,
          fatal: undefined,
        });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => excluded.length > 0)).toBe(true);
    expect(excluded[0]).toStrictEqual(['mbp-worker-1']);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});

describe('loop: the start state, the slot starts and the start beat', () => {
  it('[ADLP-14] the start state keeps the hold, the cooldowns and the slots of the same start', () => {
    const previous = sampleState({
      hold: { at: '2026-12-18T09:00:00Z', by: 'stop-flag' },
      cooldowns: [{ issue: 7, until: '2026-12-18T11:00:00Z', why: 'failed', failures: 0 }],
    });
    const plan = samplePlan({ flags: { ...samplePlan().flags, maxItems: 2 } });
    const input = {
      plan,
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
    };
    const kept = startStateOf({ ...input, previous });
    expect(kept.hold).toStrictEqual(previous.hold);
    expect(kept.cooldowns).toStrictEqual(previous.cooldowns);
    expect(kept.slots).toStrictEqual(previous.slots);
    expect(kept.caps.maxItems).toBe(2);
    expect(kept.startId).toBe('octo/mbp@20261218T120000Z');
    const other = startStateOf({ ...input, previous: { ...previous, repository: 'other/repo' } });
    expect(other.hold).toBeNull();
    expect(other.slots).toStrictEqual([]);
  });

  it('[ADLP-14C] a new start keeps the time of a cooldown and gives the issue a clean count of failures, so an issue that failed twice is tried again (exceptional)', () => {
    const previous = sampleState({
      cooldowns: [{ issue: 7, until: '2026-12-18T11:00:00Z', why: 'gate', failures: 2 }],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      { issue: 7, until: '2026-12-18T11:00:00Z', why: 'gate', failures: 0 },
    ]);
  });

  it('[ADLP-14D] a new start drops the director failures of a cooldown too, so an item that the agent-director failed twice is tried again (exceptional)', () => {
    const previous = sampleState({
      cooldowns: [
        {
          issue: 7,
          until: '2026-12-18T11:00:00Z',
          why: 'start-exited',
          failures: 1,
          director: { count: 2, cause: 'start-exited' },
        },
      ],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      { issue: 7, until: '2026-12-18T11:00:00Z', why: 'start-exited', failures: 0 },
    ]);
  });

  it('[ADLP-14E] a new start keeps the model count and failedAt of a cooldown whose newest failure is inside the window, and drops the director count (valid)', () => {
    const failedAt = '2026-12-18T01:00:00Z';
    const previous = sampleState({
      cooldowns: [
        {
          issue: 7,
          until: '2026-12-18T11:00:00Z',
          why: 'gate-failed: preflight',
          failures: 2,
          failedAt,
          stage: 'red',
          director: { count: 1, cause: 'start-exited' },
        },
      ],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      {
        issue: 7,
        until: '2026-12-18T11:00:00Z',
        why: 'gate-failed: preflight',
        failures: 2,
        failedAt,
        stage: 'red',
      },
    ]);
  });

  it('[ADLP-14F] a new start resets a cooldown whose newest failure is as old as the window or older, and drops its failedAt (valid)', () => {
    const now = Date.UTC(2026, 11, 18, 12);
    const previous = sampleState({
      cooldowns: [
        {
          issue: 7,
          until: '2026-12-17T11:00:00Z',
          why: 'gate',
          failures: 2,
          failedAt: new Date(now - ITEM_FAILURE_WINDOW_MS).toISOString(),
          stage: 'red',
        },
        {
          issue: 8,
          until: '2026-12-16T11:00:00Z',
          why: 'gate',
          failures: 5,
          failedAt: '2026-12-16T10:00:00Z',
        },
      ],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now,
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      { issue: 7, until: '2026-12-17T11:00:00Z', why: 'gate', failures: 0 },
      { issue: 8, until: '2026-12-16T11:00:00Z', why: 'gate', failures: 0 },
    ]);
  });

  it('[ADLP-14G] a cooldown of an old state file with no failedAt gets a clean count, and a failedAt that is no date does too (exceptional)', () => {
    const previous = sampleState({
      cooldowns: [
        { issue: 7, until: '2026-12-18T11:00:00Z', why: 'gate', failures: 2 },
        { issue: 8, until: '2026-12-18T11:00:00Z', why: 'gate', failures: 3, failedAt: 'soon' },
      ],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns.map((cooldown) => cooldown.failures)).toStrictEqual([0, 0]);
    expect(kept.cooldowns.map((cooldown) => 'failedAt' in cooldown)).toStrictEqual([false, false]);
  });

  it('[ADLP-14H] a window of zero resets every count, and the count of another start of a different repository is not kept at all (invalid)', () => {
    const previous = sampleState({
      cooldowns: [
        {
          issue: 7,
          until: '2026-12-18T11:00:00Z',
          why: 'gate',
          failures: 2,
          failedAt: '2026-12-18T11:59:59Z',
        },
      ],
    });
    const input = {
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      machine: 'mbp',
      prefix: 'mbp',
    };
    const zero = startStateOf({ ...input, failureWindowMs: 0, previous });
    expect(zero.cooldowns[0]?.failures).toBe(0);
    const other = startStateOf({
      ...input,
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      previous: { ...previous, repository: 'other/repo' },
    });
    expect(other.cooldowns).toStrictEqual([]);
  });

  it('[ADLP-14I] a new start writes a failedAt that is later than now as now, so the window of the count ends 24 hours after the start (exceptional)', () => {
    const now = Date.UTC(2026, 11, 18, 12);
    const previous = sampleState({
      cooldowns: [
        {
          issue: 7,
          until: '2026-12-18T11:00:00Z',
          why: 'gate',
          failures: 2,
          failedAt: '2027-12-18T12:00:00Z',
          stage: 'red',
        },
      ],
    });
    const kept = startStateOf({
      plan: samplePlan(),
      now,
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      {
        issue: 7,
        until: '2026-12-18T11:00:00Z',
        why: 'gate',
        failures: 2,
        failedAt: new Date(now).toISOString(),
        stage: 'red',
      },
    ]);
  });

  it('[ADLP-14B] a new start gives the slots of the same start a clean count of failed runs (exceptional)', () => {
    const base = sampleState({});
    const [first] = base.slots;
    expect(first).toBeDefined();
    const previous = {
      ...base,
      slots: base.slots.map((slot) => ({ ...slot, failedInRow: 3, stuckInRow: 2 })),
    };
    const kept = startStateOf({
      plan: samplePlan(),
      now: Date.UTC(2026, 11, 18, 12),
      startSha: 'a',
      failureWindowMs: ITEM_FAILURE_WINDOW_MS,
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.slots.map((slot) => [slot.failedInRow, slot.stuckInRow])).toStrictEqual(
      previous.slots.map(() => [0, 0]),
    );
  });

  it('[ADLP-15] the start line gets the previous state and whether a hold may be lifted', async () => {
    const previous = sampleState({ hold: { at: '2026-12-18T09:00:00Z', by: 'stop-flag' } });
    const seen: { previous: DirectorState | undefined; liftHold: boolean }[] = [];
    const parts = build(
      {
        mayLiftHold: () => true,
        postStartLine: (input) => {
          seen.push({ previous: input.previous, liftHold: input.liftHold });
          return done(1);
        },
      },
      previous,
    );
    const driven = drive(parts);
    expect(await driven.until(() => seen.length > 0)).toBe(true);
    expect(seen[0]?.liftHold).toBe(true);
    expect(seen[0]?.previous).toStrictEqual(previous);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-16] a slot that is not started is tried again at most once in five minutes', async () => {
    const tries: number[] = [];
    const parts: TestDeps = build(
      {
        retryStart: () => {
          tries.push(parts.clock.now());
          return done({ start: 'not-started', why: 'still down' });
        },
      },
      sampleState({
        slots: [sampleSlot({ session: { ...sampleSlot().session, state: 'not-started' } })],
      }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 10);
    expect(tries).toHaveLength(1);
    await driven.until(() => tries.length > 1, RETRY_START_EVERY_MS / TICK_MS + 2);
    expect(tries).toHaveLength(2);
    expect((tries[1] ?? 0) - (tries[0] ?? 0)).toBeGreaterThanOrEqual(RETRY_START_EVERY_MS);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-19] a failed send with a reason finishes the slot as a release with that cause and reason, and one without a reason has none (invalid, valid)', async () => {
    const requests: unknown[] = [];
    const outcomes: SendOutcome[] = [
      { kind: 'failed', cause: 'start-exited', reason: 'Error: bad flag' },
      { kind: 'failed', cause: 'session-not-ready' },
    ];
    const parts: TestDeps = build(
      {
        sendOrder: () => done(outcomes.shift() ?? { kind: 'waiting', why: 'later' }),
        finishRun: (request) => {
          requests.push(request);
          return done(finished());
        },
      },
      twoSlots({ phase: 'ordered', run: sampleRun() }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => requests.length >= 2)).toBe(true);
    expect(requests).toMatchObject([
      { from: 'release', outcome: 'failed', cause: 'start-exited', reason: 'Error: bad flag' },
      { from: 'release', outcome: 'failed', cause: 'session-not-ready' },
    ]);
    expect(requests[1]).not.toHaveProperty('reason');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-22] an ordered run keeps the stage time and the round of its order in the timing, and a run with no timing keeps none (valid)', async () => {
    const timing = freshTiming('claim-an-item', '2026-12-18T09:59:00Z');
    const parts: TestDeps = build(
      {
        claimForFreeSlots: claimOnce(sampleClaimed()),
        prepareOrder: () =>
          done({
            kind: 'ordered' as const,
            order: sampleOrder({ round: 3 }),
            targetBranch: 'issue-12',
            step: 'read',
            note: undefined,
            stageSince: '2026-12-18T09:00:00Z',
          }),
      },
      sampleState({
        slots: [sampleSlot({ phase: 'claimed', run: sampleRun({ timing }) })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => parts.cell.get().slots[0]?.run?.entry !== null)).toBe(true);
    expect(parts.cell.get().slots[0]?.run?.timing).toStrictEqual({
      ...timing,
      stageSince: '2026-12-18T09:00:00Z',
      round: 3,
    });
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-99] an order that cannot be made logs the cause and the first 2000 characters of the detail in the event order-failed, and the slot is finished with the cause (exceptional)', async () => {
    const causes: (string | undefined)[] = [];
    const parts: TestDeps = build(
      {
        claimForFreeSlots: claimOnce(sampleClaimed()),
        prepareOrder: () =>
          done({
            kind: 'failed' as const,
            cause: 'snapshot-unreadable',
            detail: `gh: HTTP 502 ${'x'.repeat(3000)}`,
            worktree: undefined,
          }),
        finishRun: (input) => {
          causes.push(input.cause);
          return done({ kind: 'no-run' });
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'claimed', run: sampleRun() })] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => causes.length > 0)).toBe(true);
    expect(causes[0]).toBe('snapshot-unreadable');
    const logged = parts.log.events.filter((event) => event.event === 'order-failed');
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]?.detail).toMatchObject({ cause: 'snapshot-unreadable' });
    expect(JSON.stringify(logged[0]?.detail)).toContain('gh: HTTP 502');
    expect(JSON.stringify(logged[0]?.detail).length).toBeLessThan(2100);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-22C] an ordered run records the target branch of its order in the run record (valid)', async () => {
    const parts: TestDeps = build(
      {
        claimForFreeSlots: claimOnce(sampleClaimed()),
        prepareOrder: () =>
          done({
            kind: 'ordered' as const,
            order: sampleOrder({ round: 1 }),
            targetBranch: 'feature-x',
            step: 'read',
            note: undefined,
            stageSince: null,
          }),
      },
      sampleState({ slots: [sampleSlot({ phase: 'claimed', run: sampleRun() })] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => parts.cell.get().slots[0]?.run?.entry !== null)).toBe(true);
    expect(parts.cell.get().slots[0]?.run?.targetBranch).toBe('feature-x');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-23] a line with no model work gives the timing its stage time and no round before the run ends (valid, exceptional)', async () => {
    const timing = freshTiming('claim-an-item', '2026-12-18T09:59:00Z');
    const requests: unknown[] = [];
    const parts: TestDeps = build(
      {
        claimForFreeSlots: claimOnce(sampleClaimed()),
        prepareOrder: () =>
          done({
            kind: 'no-model' as const,
            result: {
              outcome: 'blocked' as const,
              releaseReason: 'blocked' as const,
              effects: [],
              routeLine: 'waiting',
              step: 'route',
              summary: 'waiting',
            },
            stageSince: '2026-12-18T09:00:00Z',
          }),
        finishRun: (request) => {
          requests.push(request);
          return done(finished());
        },
      },
      sampleState({
        slots: [sampleSlot({ phase: 'claimed', run: sampleRun({ timing }) })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(parts.cell.get().slots[0]?.run?.timing).toStrictEqual({
      ...timing,
      stageSince: '2026-12-18T09:00:00Z',
      round: null,
    });
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-17] a missing process file stops the start with exit 1 and no state write', async () => {
    const parts = testDeps({ steps: quietSteps() });
    const driven = drive(parts);
    await driven.until(() => driven.end() !== undefined, 3);
    expect(driven.end()?.exit).toBe(1);
    expect(parts.files.written).toHaveLength(0);
    expect(parts.steps.calls).not.toContain('ensureSlots');
  });

  it('[ADLP-18] when no slot can start, the loop does not end: it warns once, goes on, and a later retryStart brings the slot up (exceptional)', async () => {
    const reasons: string[] = [];
    const tries: number[] = [];
    const parts: TestDeps = build(
      {
        ensureSlots: () =>
          done({
            reports: [
              {
                slot: 'mbp-worker-1',
                harness: 'claude',
                model: 'm',
                start: 'not-started',
                why: 'no',
              },
            ],
            warnings: ['one warning'],
            pendingChange: new Map(),
            retiring: [],
          }),
        retryStart: () => {
          tries.push(parts.clock.now());
          return done({ start: 'ready', why: undefined });
        },
        endAll: (input) => {
          reasons.push(input.reason);
          return done({ exit: 0, lines: ['ended'] });
        },
      },
      sampleState({
        slots: [sampleSlot({ session: { ...sampleSlot().session, state: 'not-started' } })],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => tries.length > 0, 6)).toBe(true);
    expect(driven.end()).toBeUndefined();
    expect(reasons).toStrictEqual([]);
    expect(parts.log.warnings).toStrictEqual([
      'one warning',
      'contribute: no slot is usable yet; the runner tries the starts again',
    ]);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(reasons).toStrictEqual(['drain']);
    expect(driven.failure()).toBeUndefined();
  });

  it('[ADLP-20] after go the loop starts one start beat, and a stop ends it with no beat after the end line (valid, exceptional)', async () => {
    const order: string[] = [];
    const parts = build({
      beatStartLine: () => {
        order.push('beat');
        return done({ kind: 'edited', id: 1 });
      },
      endAll: () => {
        order.push('end');
        return done({ exit: 0, lines: ['ended'] });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => order.includes('beat'))).toBe(true);
    expect(order).toStrictEqual(['beat']);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    await driven.settled;
    const afterEnd = order.length;
    await parts.clock.advance(10 * BEAT_EVERY_MS);
    expect(order).toHaveLength(afterEnd);
    expect(order.at(-1)).toBe('end');
    expect(order.filter((word) => word === 'end')).toHaveLength(1);
  });

  it('[ADLP-90] the loop builds its tracker with the trusted logins of the plan config (valid)', async () => {
    const parts = testDeps({
      steps: quietSteps(),
      texts: TEXTS,
      plan: { config: sampleConfig({ trustedLogins: ['octo-bot', 'dev2'] }) },
    });
    const seen: (readonly string[])[] = [];
    const deps = {
      ...parts.deps,
      tracker: (_repository: string, trustedLogins: readonly string[]) => {
        seen.push(trustedLogins);
        return parts.tracker;
      },
    };
    const driven = drive({ ...parts, deps });
    expect(await driven.until(() => seen.length > 0)).toBe(true);
    expect(seen[0]).toStrictEqual(['octo-bot', 'dev2']);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    await driven.settled;
  });
});
