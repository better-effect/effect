import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type {
  CheckFailed,
  CoreError,
  StateError,
  DirectorState,
  SlotRecord,
} from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import type { FinishResult, Steps, WatchMemory, WatchOutcome } from '../src/steps.ts';
import type { SendOutcome } from '@better-effect/zf-sessions';
import type { DirectorEnd } from '../src/loop.ts';
import { runDirector } from '../src/loop.ts';
import { startStateOf } from '../src/loop-start.ts';
import {
  BEAT_EVERY_MS,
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
    return done({ claimed, idle: [], boardFailure: undefined, fatal: undefined });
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

describe('loop: unit tests generated from this BDD description: Given slots and fake hooks, When ticks run, Then the hooks are called in the order of §A14, slots never wait for each other, every state change goes through the cell, and every stop ends with endAll', () => {
  it('[ADLP-01] a free slot is claimed, gets a beat, a work order and its order is sent', async () => {
    const parts = build({ claimForFreeSlots: claimOnce(sampleClaimed()) });
    const driven = drive(parts);
    expect(await driven.until(() => parts.steps.calls.includes('sendOrder'))).toBe(true);
    const calls = parts.steps.calls;
    const order = ['claimForFreeSlots', 'startBeat', 'prepareOrder', 'sendOrder'].map((name) =>
      calls.findIndex((call) => call === name),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].toSorted((a, b) => a - b)).toStrictEqual(order);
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
          return done({ exit: 0, endPosted: true, lines: ['ended'] });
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
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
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
    release();
    expect(await driven.until(() => sentFor.includes('mbp-worker-1'))).toBe(true);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLP-08] the first signal drains: no claim is read and endAll gets the reason drain', async () => {
    const reasons: string[] = [];
    const parts = build({
      endAll: (input) => {
        reasons.push(input.reason);
        return done({ exit: 0, endPosted: true, lines: ['ended'] });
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
    expect(parts.steps.calls).toContain('stopNow');
    expect(driven.end()?.exit).toBe(130);
    expect(driven.end()?.reason).toBe('now');
  });

  it('[ADLP-10] a hold of the state stops the claims', async () => {
    const parts = build({}, sampleState({ hold: { at: '2026-12-18T09:00:00Z', by: 'sweep-log' } }));
    const driven = drive(parts);
    await driven.until(() => false, 3);
    expect(parts.steps.calls).not.toContain('claimForFreeSlots');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
  });

  it('[ADLP-11] a defect in a hook stops the runs, ends with endAll(error) and exit 4', async () => {
    const reasons: string[] = [];
    const parts = build(
      {
        watchSlot: () => panic('hook defect'),
        endAll: (input) => {
          reasons.push(input.reason);
          return done({ exit: 0, endPosted: true, lines: ['ended'] });
        },
      },
      sampleState({ slots: [running()] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.exit).toBe(4);
    expect(driven.end()?.reason).toBe('error');
    expect(reasons).toStrictEqual(['error']);
    expect(parts.steps.calls).toContain('stopNow');
  });

  it('[ADLP-12] a cap drains and ends with the reason cap and exit 0', async () => {
    const reasons: string[] = [];
    const parts = build({
      capsReached: () => ({ kind: 'drain', by: 'cap', reason: 'cap', why: 'max items' }),
      endAll: (input) => {
        reasons.push(input.reason);
        return done({ exit: 0, endPosted: true, lines: ['ended'] });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(reasons).toStrictEqual(['cap']);
    expect(driven.end()?.exit).toBe(0);
    expect(parts.steps.calls).toContain('applyStop');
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
        return done({ claimed: [], idle: [], boardFailure: undefined, fatal: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => excluded.length > 0)).toBe(true);
    expect(excluded[0]).toStrictEqual(['mbp-worker-1']);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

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
      machine: 'mbp',
      prefix: 'mbp',
      previous,
    });
    expect(kept.cooldowns).toStrictEqual([
      { issue: 7, until: '2026-12-18T11:00:00Z', why: 'start-exited', failures: 0 },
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

  it('[ADLP-18] when no slot can start, the director ends with the reason no-slot', async () => {
    const reasons: string[] = [];
    const parts = build({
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
      endAll: (input) => {
        reasons.push(input.reason);
        return done({ exit: 0, endPosted: true, lines: ['ended'] });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined, 3)).toBe(true);
    expect(reasons).toStrictEqual(['no-slot']);
    expect(parts.log.warnings).toStrictEqual(['one warning']);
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
        return done({ exit: 0, endPosted: true, lines: ['ended'] });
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
});
