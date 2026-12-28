import { describe, expect, it } from '@rstest/core';
import { limitsOf } from '@better-effect/zf-process-rules';
import type { AgentStatus, Limits } from '@better-effect/zf-model';
import {
  coreHealthOf,
  IDLE_GRACE_MS,
  memoryOf,
  nextMemory,
  observe,
  runViewOf,
  STUCK_REASONS,
  stuckCountAfter,
  summaryOf,
} from '../src/watch.ts';
import type { Observed, RunView, WatchDecision, WatchInput, WatchMemory } from '../src/watch.ts';
import { sampleRun, SAMPLE_RUN } from '@better-effect/zf-testkit';

const MINUTE = 60_000;
const SECOND = 1000;
const TICK = 15 * SECOND;
const START = Date.UTC(2026, 11, 18, 10);
const LIMITS: Limits = limitsOf('').limits;

function runOf(patch: Partial<RunView> = {}): RunView {
  return {
    runId: SAMPLE_RUN,
    issue: 12,
    state: 'red',
    startedAt: START,
    promptSentAt: START,
    nudges: 0,
    lastActivityAt: undefined,
    ...patch,
  };
}

function inputOf(at: number, patch: Partial<WatchInput> = {}): WatchInput {
  return {
    now: START + at,
    agent: { kind: 'agent', status: 'working' },
    screen: 'screen',
    result: 'none',
    telemetry: 'no-data',
    head: undefined,
    runFolderChangedAt: undefined,
    ...patch,
  };
}

function statusInput(at: number, status: AgentStatus, patch: Partial<WatchInput> = {}): WatchInput {
  return inputOf(at, { agent: { kind: 'agent', status }, ...patch });
}

function telemetryOf(verdict: string): WatchInput['telemetry'] {
  return {
    state: 'model',
    verdict,
    tokensIn: 0,
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
    unpriced: [],
  };
}

function lastOf(
  run: RunView,
  inputs: readonly WatchInput[],
  start: WatchMemory = memoryOf(run, START),
): Observed {
  let memory = start;
  let seen: Observed = { decision: { kind: 'skip' }, memory };
  for (const input of inputs) {
    seen = observe(run, input, LIMITS, memory);
    memory = seen.memory;
  }
  return seen;
}

function decisionOf(run: RunView, inputs: readonly WatchInput[]): WatchDecision {
  return lastOf(run, inputs).decision;
}

function ticksOf(
  from: number,
  to: number,
  make: (at: number) => WatchInput,
): readonly WatchInput[] {
  const list: WatchInput[] = [];
  for (let at = from; at <= to; at += TICK) list.push(make(at));
  return list;
}

describe('watch: unit tests generated from this BDD description: Given the facts of a running run and the memory of earlier ticks, When observe runs, Then it gives the verdict of the first row that matches, never stops a long run that shows activity, nudges an idle slot twice, treats the status error of herdr-core as a wait of the provider and never as a dialog, and never calls a port', () => {
  it('[ADWA-02] row 0: herdr-core gives no answer, the verdict is skip and the miss is counted', () => {
    const seen = lastOf(runOf(), [inputOf(TICK, { agent: { kind: 'no-answer' } })]);
    expect(seen.decision).toStrictEqual({ kind: 'skip' });
    expect(seen.memory.missedTicks).toBe(1);
  });

  it('[ADWA-03] row 1: the agent is gone', () => {
    expect(decisionOf(runOf(), [inputOf(TICK, { agent: { kind: 'gone' } })])).toStrictEqual({
      kind: 'session-lost',
    });
  });

  it('[ADWA-04] row 2: the agent is blocked', () => {
    expect(decisionOf(runOf(), [statusInput(TICK, 'blocked')])).toStrictEqual({ kind: 'blocked' });
  });

  it('[ADWA-31] the status error is no dialog: a provider verdict waits, a result file ends the turn, and any other error waits once with the event and keeps waiting with no stop and no nudge (valid, invalid)', () => {
    const run = runOf();
    for (const verdict of ['provider-errors', 'provider-stopped', 'usage-limit']) {
      expect(
        decisionOf(run, [statusInput(TICK, 'error', { telemetry: telemetryOf(verdict) })]),
      ).toStrictEqual({ kind: 'provider-wait', verdict, first: true });
    }
    expect(decisionOf(run, [statusInput(TICK, 'error', { result: 'this-run' })])).toStrictEqual({
      kind: 'turn-ended',
    });
    expect(decisionOf(run, [statusInput(TICK, 'error', { result: 'unreadable' })])).toStrictEqual({
      kind: 'turn-ended',
    });
    const first = lastOf(run, [statusInput(TICK, 'error')]);
    expect(first.decision).toStrictEqual({
      kind: 'provider-wait',
      verdict: 'agent-error',
      first: true,
    });
    const later = lastOf(run, [statusInput(TICK, 'error')], first.memory);
    expect(later.decision).toStrictEqual({
      kind: 'provider-wait',
      verdict: 'agent-error',
      first: false,
    });
    const long = lastOf(
      run,
      ticksOf(TICK, 60 * MINUTE, (at) => statusInput(at, 'error')),
    );
    expect(long.decision).toMatchObject({ kind: 'provider-wait', verdict: 'agent-error' });
    const other = decisionOf(run, [statusInput(TICK, 'error', { result: 'other-run' })]);
    expect(other.kind).toBe('provider-wait');
  });

  it('[ADWA-30] the idle grace counts from the newest prompt, not from the status alone: an idle status that is older than 60 seconds but follows a prompt of 10 seconds ago gets no nudge', () => {
    const run = runOf({ promptSentAt: START + 5 * MINUTE });
    const early = lastOf(run, [
      statusInput(0, 'idle'),
      statusInput(5 * MINUTE + 10 * SECOND, 'idle'),
    ]);
    expect(early.decision.kind).toBe('working');
    const late = lastOf(run, [
      statusInput(0, 'idle'),
      statusInput(5 * MINUTE + IDLE_GRACE_MS, 'idle'),
    ]);
    expect(late.decision).toStrictEqual({ kind: 'nudge', count: 1 });
  });

  it('[ADWA-05] row 3: idle or done with a result of this run is the end of the turn', () => {
    expect(decisionOf(runOf(), [statusInput(TICK, 'idle', { result: 'this-run' })])).toStrictEqual({
      kind: 'turn-ended',
    });
    expect(decisionOf(runOf(), [statusInput(TICK, 'done', { result: 'this-run' })])).toStrictEqual({
      kind: 'turn-ended',
    });
  });

  it('[ADWA-06] row 4: idle with no result for 60 seconds gets a nudge, and not again before 60 seconds', () => {
    const run = runOf();
    const first = lastOf(run, [statusInput(TICK, 'idle')]);
    expect(first.decision.kind).toBe('working');
    const second = lastOf(run, [
      statusInput(TICK, 'idle'),
      statusInput(TICK + IDLE_GRACE_MS, 'idle'),
    ]);
    expect(second.decision).toStrictEqual({ kind: 'nudge', count: 1 });
    expect(second.memory.nudgedAt).toBe(START + TICK + IDLE_GRACE_MS);
    const third = observe(
      run,
      statusInput(TICK + IDLE_GRACE_MS + TICK, 'idle'),
      LIMITS,
      second.memory,
    );
    expect(third.decision.kind).toBe('working');
  });

  it('[ADWA-07] row 5: a provider verdict with a working agent is a wait, first once', () => {
    const run = runOf();
    const input = (at: number): WatchInput =>
      statusInput(at, 'working', { telemetry: telemetryOf('provider-errors') });
    const first = lastOf(run, [input(TICK)]);
    expect(first.decision).toStrictEqual({
      kind: 'provider-wait',
      verdict: 'provider-errors',
      first: true,
    });
    const second = observe(run, input(2 * TICK), LIMITS, first.memory);
    expect(second.decision).toStrictEqual({
      kind: 'provider-wait',
      verdict: 'provider-errors',
      first: false,
    });
    const usage = lastOf(run, [
      statusInput(TICK, 'working', { telemetry: telemetryOf('usage-limit') }),
    ]);
    expect(usage.decision.kind).toBe('provider-wait');
  });

  it('[ADWA-08] row 6: hung-model is stuck at once', () => {
    expect(
      decisionOf(runOf(), [statusInput(TICK, 'working', { telemetry: telemetryOf('hung-model') })]),
    ).toStrictEqual({ kind: 'stuck', cause: 'hung-model' });
  });

  it('[ADWA-09] row 7: hung-tool is stuck at once', () => {
    expect(
      decisionOf(runOf(), [statusInput(TICK, 'working', { telemetry: telemetryOf('hung-tool') })]),
    ).toStrictEqual({ kind: 'stuck', cause: 'hung-tool' });
  });

  it('[ADWA-10] row 7b: died is stuck, while provider-stopped and usage-limit only wait', () => {
    expect(
      decisionOf(runOf(), [statusInput(TICK, 'working', { telemetry: telemetryOf('died') })]),
    ).toStrictEqual({ kind: 'stuck', cause: 'died' });
    expect(
      decisionOf(runOf(), [
        statusInput(TICK, 'working', { telemetry: telemetryOf('provider-stopped') }),
      ]).kind,
    ).toBe('provider-wait');
  });

  it('[ADWA-11] row 8: no telemetry and a screen that did not change for the silent-run limit', () => {
    const seen = decisionOf(
      runOf(),
      ticksOf(TICK, LIMITS.silentRun, (at) => inputOf(at)),
    );
    expect(seen).toStrictEqual({ kind: 'stuck', cause: 'silent-run' });
  });

  it('[ADWA-12] row 9: a run older than the active-run limit with no progress is stuck', () => {
    const run = runOf();
    const inputs = ticksOf(TICK, LIMITS.activeRun, (at) =>
      inputOf(at, { screen: `screen ${String(at)}`, telemetry: telemetryOf('ok') }),
    );
    expect(decisionOf(run, inputs)).toStrictEqual({ kind: 'stuck', cause: 'active-run' });
  });

  it('[ADWA-13] row 10: an unknown status for longer than the silence limit is stuck', () => {
    expect(decisionOf(runOf(), [statusInput(TICK, 'unknown')]).kind).toBe('working');
    const memory = lastOf(runOf(), [statusInput(TICK, 'unknown')]).memory;
    const late = observe(
      runOf(),
      statusInput(TICK + LIMITS.silence + SECOND, 'unknown'),
      LIMITS,
      memory,
    );
    expect(late.decision).toStrictEqual({ kind: 'stuck', cause: 'unknown-state' });
  });

  it('[ADWA-14] a run of 3 hours with a changing screen and a commit each hour is never stuck', () => {
    const run = runOf();
    const inputs = ticksOf(TICK, 3 * 60 * MINUTE, (at) =>
      inputOf(at, {
        screen: `screen ${String(at)}`,
        head: `sha-${String(Math.floor(at / (60 * MINUTE)))}`,
      }),
    );
    expect(inputs).toHaveLength(720);
    let memory = memoryOf(run, START);
    const kinds = new Set<string>();
    for (const input of inputs) {
      const seen = observe(run, input, LIMITS, memory);
      memory = seen.memory;
      kinds.add(seen.decision.kind);
    }
    expect([...kinds]).toStrictEqual(['working']);
  });

  it('[ADWA-15] no telemetry and one screen: working at 29:45, stuck silent-run at 30:00', () => {
    const run = runOf();
    const before = ticksOf(TICK, 29 * MINUTE + 45 * SECOND, (at) => inputOf(at));
    expect(decisionOf(run, before).kind).toBe('working');
    const at = ticksOf(TICK, 30 * MINUTE, (time) => inputOf(time));
    expect(decisionOf(run, at)).toStrictEqual({ kind: 'stuck', cause: 'silent-run' });
  });

  it('[ADWA-16] a hung-model row from minute 10 is stuck hung-model at minute 10', () => {
    const run = runOf();
    const inputs = ticksOf(TICK, 10 * MINUTE, (at) =>
      inputOf(at, {
        screen: `screen ${String(at)}`,
        telemetry: telemetryOf(at >= 10 * MINUTE ? 'hung-model' : 'ok'),
      }),
    );
    expect(decisionOf(run, inputs)).toStrictEqual({ kind: 'stuck', cause: 'hung-model' });
    expect(decisionOf(run, inputs.slice(0, -1)).kind).toBe('working');
  });

  it('[ADWA-17] memoryOf after a restart starts the silent clock at the last activity and the first read does not move it', () => {
    const run = runOf({ lastActivityAt: START + 5 * MINUTE, promptSentAt: START + MINUTE });
    const memory = memoryOf(run, START + 10 * MINUTE);
    expect(memory.screenChangedAt).toBe(START + 5 * MINUTE);
    expect(memory.statusSince).toBe(START + 10 * MINUTE);
    const first = nextMemory(memory, inputOf(10 * MINUTE + TICK, { screen: 'seen once' }));
    expect(first.screenChangedAt).toBe(START + 5 * MINUTE);
    const second = nextMemory(first, inputOf(10 * MINUTE + 2 * TICK, { screen: 'changed' }));
    expect(second.screenChangedAt).toBe(START + 10 * MINUTE + 2 * TICK);
    expect(memoryOf(runOf(), START).screenChangedAt).toBe(START);
  });

  it('[ADWA-18] summaryOf gives the line of the token', () => {
    expect(summaryOf(runOf(), 'working', START + 7 * MINUTE + 20 * SECOND)).toBe(
      '#12 red working 7m',
    );
  });

  it('[ADWA-19] coreHealthOf: 5 misses are silent first, 6 are silent, a server down for 120 s is core-down', () => {
    const base = { coreRuns: undefined, coreDownSince: undefined, coreDownMs: 120_000, now: START };
    expect(coreHealthOf({ ...base, missedTicks: 4 })).toStrictEqual({ kind: 'ok' });
    expect(coreHealthOf({ ...base, missedTicks: 5 })).toStrictEqual({
      kind: 'silent',
      first: true,
    });
    expect(coreHealthOf({ ...base, missedTicks: 6 })).toStrictEqual({
      kind: 'silent',
      first: false,
    });
    expect(
      coreHealthOf({
        missedTicks: 5,
        coreRuns: false,
        coreDownSince: START - 120_000,
        coreDownMs: 120_000,
        now: START,
      }),
    ).toStrictEqual({ kind: 'core-down' });
    expect(
      coreHealthOf({
        missedTicks: 5,
        coreRuns: false,
        coreDownSince: START - 119_000,
        coreDownMs: 120_000,
        now: START,
      }).kind,
    ).toBe('silent');
  });

  it('[ADWA-20] provider errors with a silent screen for 40 minutes stay a wait, announced once', () => {
    const run = runOf();
    let memory = memoryOf(run, START);
    const announced: boolean[] = [];
    for (const input of ticksOf(TICK, 40 * MINUTE, (at) =>
      statusInput(at, 'working', { telemetry: telemetryOf('provider-errors') }),
    )) {
      const seen = observe(run, input, LIMITS, memory);
      memory = seen.memory;
      expect(seen.decision.kind).toBe('provider-wait');
      if (seen.decision.kind === 'provider-wait' && seen.decision.first) announced.push(true);
    }
    expect(announced).toHaveLength(1);
  });

  it('[ADWA-21] idle with a result of another run is no end of turn and is nudged after 60 seconds', () => {
    const run = runOf();
    const early = decisionOf(run, [statusInput(TICK, 'idle', { result: 'other-run' })]);
    expect(early.kind).toBe('working');
    const late = decisionOf(run, [
      statusInput(TICK, 'idle', { result: 'other-run' }),
      statusInput(TICK + IDLE_GRACE_MS, 'idle', { result: 'other-run' }),
    ]);
    expect(late).toStrictEqual({ kind: 'nudge', count: 1 });
  });

  it('[ADWA-22] working with a result of this run is still working', () => {
    expect(decisionOf(runOf(), [inputOf(TICK, { result: 'this-run' })]).kind).toBe('working');
  });

  it('[ADWA-23] a limits file without silent-run takes the default of 30 minutes and names the key', () => {
    const read = limitsOf('- `hung-model`: 10 minutes.');
    expect(read.limits.silentRun).toBe(1_800_000);
    expect(read.missing).toContain('silent-run');
  });

  it('[ADWA-24] idle, two nudges done and 60 seconds more give no-result', () => {
    const run = runOf({ nudges: 2 });
    const seen = decisionOf(run, [
      statusInput(TICK, 'idle'),
      statusInput(TICK + IDLE_GRACE_MS, 'idle'),
    ]);
    expect(seen).toStrictEqual({ kind: 'no-result' });
  });

  it('[ADWA-43] a slot whose finish waits is not idle: no nudge and no no-result however long it waits, and the grace starts again when the wait ends (valid)', () => {
    for (const nudges of [0, 2]) {
      const run = runOf({ nudges });
      const waited = lastOf(
        run,
        ticksOf(TICK, 30 * MINUTE, (at) => statusInput(at, 'idle', { finishWaits: true })),
      );
      expect(waited.decision).toStrictEqual({ kind: 'working', summary: '#12 red finishing 30m' });
      const soon = observe(run, statusInput(30 * MINUTE + TICK, 'idle'), LIMITS, waited.memory);
      expect(soon.decision.kind).toBe('working');
      const later = lastOf(
        run,
        ticksOf(30 * MINUTE + TICK, 32 * MINUTE, (at) => statusInput(at, 'idle')).slice(0, 4),
        waited.memory,
      );
      expect(later.decision.kind).toBe(nudges === 0 ? 'nudge' : 'no-result');
    }
  });

  it('[ADWA-44] a waiting finish hides no result, no dialog and no lost session (invalid, exceptional)', () => {
    const run = runOf({ nudges: 2 });
    const wait = { finishWaits: true };
    expect(
      decisionOf(run, [statusInput(TICK, 'idle', { ...wait, result: 'this-run' })]),
    ).toStrictEqual({ kind: 'turn-ended' });
    expect(decisionOf(run, [statusInput(TICK, 'blocked', wait)])).toStrictEqual({
      kind: 'blocked',
    });
    expect(decisionOf(run, [inputOf(TICK, { ...wait, agent: { kind: 'gone' } })])).toStrictEqual({
      kind: 'session-lost',
    });
  });

  it('[ADWA-25] unknown for 15:01 is stuck unknown-state and for 14:59 it is working', () => {
    const run = runOf();
    const start = lastOf(run, [statusInput(0, 'unknown')]).memory;
    const under = observe(run, statusInput(14 * MINUTE + 59 * SECOND, 'unknown'), LIMITS, start);
    expect(under.decision.kind).toBe('working');
    const over = observe(run, statusInput(15 * MINUTE + SECOND, 'unknown'), LIMITS, start);
    expect(over.decision).toStrictEqual({ kind: 'stuck', cause: 'unknown-state' });
  });

  it('[ADWA-42] a result of this run under the status unknown ends the turn at once, also after the silence limit, while a result of another run does not (valid, invalid)', () => {
    const run = runOf();
    const start = lastOf(run, [statusInput(0, 'unknown')]).memory;
    const late = 15 * MINUTE + SECOND;
    const mine = observe(run, statusInput(late, 'unknown', { result: 'this-run' }), LIMITS, start);
    expect(mine.decision).toStrictEqual({ kind: 'turn-ended' });
    const unreadable = observe(
      run,
      statusInput(late, 'unknown', { result: 'unreadable' }),
      LIMITS,
      start,
    );
    expect(unreadable.decision).toStrictEqual({ kind: 'turn-ended' });
    const other = observe(
      run,
      statusInput(late, 'unknown', { result: 'other-run' }),
      LIMITS,
      start,
    );
    expect(other.decision).toStrictEqual({ kind: 'stuck', cause: 'unknown-state' });
  });

  it('[ADWA-40] STUCK_REASONS lists the eight stuck reasons once each, in one frozen list (valid)', () => {
    expect(STUCK_REASONS).toStrictEqual([
      'hung-model',
      'hung-tool',
      'died',
      'silent-run',
      'active-run',
      'unknown-state',
      'provider-wait',
      'agent-error',
    ]);
    expect(Object.isFrozen(STUCK_REASONS)).toBe(true);
    expect(new Set(STUCK_REASONS).size).toBe(STUCK_REASONS.length);
  });

  it('[ADWA-41] a stuck decision of the watch names a reason of the list, and the words that are not stuck are not in it (invalid, exceptional)', () => {
    const run = runOf();
    const start = lastOf(run, [statusInput(0, 'unknown')]).memory;
    const over = observe(run, statusInput(15 * MINUTE + SECOND, 'unknown'), LIMITS, start);
    expect(
      over.decision.kind === 'stuck' ? STUCK_REASONS.includes(over.decision.cause) : false,
    ).toBe(true);
    for (const word of ['session-lost', 'no-result', 'run-folder-unreadable', '']) {
      expect(STUCK_REASONS.some((reason) => reason === word)).toBe(false);
    }
  });

  it('[ADWA-26] stuckCountAfter counts a cause and resets with none', () => {
    expect(stuckCountAfter(2, 'hung-tool')).toBe(3);
    expect(stuckCountAfter(2, undefined)).toBe(0);
  });

  it('[ADWA-27] an unreadable result file while idle ends the turn', () => {
    expect(
      decisionOf(runOf(), [statusInput(TICK, 'idle', { result: 'unreadable' })]),
    ).toStrictEqual({
      kind: 'turn-ended',
    });
  });

  it('[ADWA-28] runViewOf takes the start from the run id and the other times from the record', () => {
    const view = runViewOf(
      sampleRun({
        promptSentAt: '2026-12-18T10:01:00Z',
        lastActivityAt: '2026-12-18T10:05:00Z',
        nudges: 1,
      }),
    );
    expect(view).toMatchObject({
      startedAt: START,
      promptSentAt: START + MINUTE,
      lastActivityAt: START + 5 * MINUTE,
      nudges: 1,
      issue: 3562,
    });
    expect(
      runViewOf(sampleRun({ promptSentAt: null, lastActivityAt: null })).lastActivityAt,
    ).toBeUndefined();
  });
  it('[ADWA-32] a usage-limit verdict held for 120 minutes ends stuck provider-wait, and at 119 minutes it still waits (exceptional)', () => {
    const run = runOf();
    const hold = (until: number): Observed =>
      lastOf(
        run,
        ticksOf(0, until, (at) =>
          statusInput(at, 'working', { telemetry: telemetryOf('usage-limit') }),
        ),
      );
    const before = hold(119 * MINUTE);
    expect(before.decision).toMatchObject({ kind: 'provider-wait', verdict: 'usage-limit' });
    expect(before.memory.providerSince).toBe(START);
    const after = hold(120 * MINUTE);
    expect(after.decision).toStrictEqual({ kind: 'stuck', cause: 'provider-wait' });
  });

  it('[ADWA-33] the status error with no result file for 120 minutes ends with its own cause agent-error, not as a wait of the provider (exceptional)', () => {
    const run = runOf();
    const seen = lastOf(
      run,
      ticksOf(0, 120 * MINUTE, (at) => statusInput(at, 'error')),
    );
    expect(seen.decision).toStrictEqual({ kind: 'stuck', cause: 'agent-error' });
    const short = lastOf(
      run,
      ticksOf(0, 30 * MINUTE, (at) => statusInput(at, 'error')),
    );
    expect(short.decision).toMatchObject({ kind: 'provider-wait', verdict: 'agent-error' });
  });

  it('[ADWA-45] a run that a restart recovers in the status error keeps the time of its error, so restarts do not start the 120 minutes again (valid)', () => {
    const run = runViewOf(
      sampleRun({
        promptSentAt: '2026-12-18T10:01:00Z',
        lastActivityAt: '2026-12-18T11:15:00Z',
        lastWorkingAt: '2026-12-18T10:05:00.000Z',
      }),
    );
    const early = lastOf(run, [statusInput(124 * MINUTE, 'error')]);
    expect(early.decision).toStrictEqual({
      kind: 'provider-wait',
      verdict: 'agent-error',
      first: false,
    });
    expect(early.memory.providerSince).toBe(START + 5 * MINUTE);
    expect(lastOf(run, [statusInput(125 * MINUTE, 'error')]).decision).toStrictEqual({
      kind: 'stuck',
      cause: 'agent-error',
    });
    const resumed = lastOf(run, [statusInput(76 * MINUTE, 'working')]);
    expect(resumed.memory.providerSince).toBeUndefined();
  });

  it('[ADWA-46] with no time of the error in the record the first look counts from the last sign of life: the screen, the prompt or the run folder, whichever is latest (exceptional)', () => {
    const run = runOf({ promptSentAt: START + MINUTE, lastActivityAt: START + 2 * MINUTE });
    const at = (minutes: number, patch: Partial<WatchInput> = {}): WatchDecision =>
      decisionOf(run, [statusInput(minutes * MINUTE, 'error', patch)]);
    expect(at(121).kind).toBe('provider-wait');
    expect(at(122)).toStrictEqual({ kind: 'stuck', cause: 'agent-error' });
    expect(at(122, { runFolderChangedAt: START + 30 * MINUTE }).kind).toBe('provider-wait');
    const prompted = runOf({ promptSentAt: START + 50 * MINUTE, lastActivityAt: START });
    expect(decisionOf(prompted, [statusInput(122 * MINUTE, 'error')]).kind).toBe('provider-wait');
  });

  it('[ADWA-47] a statement of the provider at the first look, and an error after an earlier look, count from now (invalid)', () => {
    const old = runOf({ lastActivityAt: START });
    const limited = lastOf(old, [
      statusInput(300 * MINUTE, 'error', { telemetry: telemetryOf('usage-limit') }),
    ]);
    expect(limited.decision).toMatchObject({ kind: 'provider-wait', verdict: 'usage-limit' });
    expect(limited.memory.providerSince).toBe(START + 300 * MINUTE);
    const later = lastOf(old, [inputOf(10 * MINUTE), statusInput(10 * MINUTE + TICK, 'error')]);
    expect(later.memory.providerSince).toBe(START + 10 * MINUTE + TICK);
  });

  it('[ADWA-34] a verdict that clears resets the wait, and a new verdict starts it again (valid)', () => {
    const run = runOf();
    const verdict = (at: number): WatchInput =>
      statusInput(at, 'working', {
        telemetry: telemetryOf('provider-errors'),
        screen: `screen ${String(at)}`,
      });
    const held = lastOf(run, ticksOf(0, 100 * MINUTE, verdict));
    expect(held.memory.providerSince).toBe(START);
    const cleared = observe(
      run,
      statusInput(100 * MINUTE + TICK, 'working', { screen: 'a new screen' }),
      LIMITS,
      held.memory,
    );
    expect(cleared.decision.kind).toBe('working');
    expect(cleared.memory.providerSince).toBeUndefined();
    const again = lastOf(run, ticksOf(101 * MINUTE, 200 * MINUTE, verdict), cleared.memory);
    expect(again.decision).toMatchObject({ kind: 'provider-wait' });
    expect(again.memory.providerSince).toBe(START + 101 * MINUTE);
    const turn = observe(
      run,
      statusInput(201 * MINUTE, 'error', { result: 'this-run' }),
      LIMITS,
      again.memory,
    );
    expect(turn.decision.kind).toBe('turn-ended');
    expect(turn.memory.providerSince).toBeUndefined();
  });

  it('[ADWA-35] a clock jump of 3 hours between two ticks gives no silent-run and no active-run and reports the shift (exceptional)', () => {
    const run = runOf();
    const first = observe(run, inputOf(TICK), LIMITS, memoryOf(run, START));
    expect(first.clockJump).toBeUndefined();
    const jumped = observe(run, inputOf(TICK + 3 * 60 * MINUTE), LIMITS, first.memory);
    expect(jumped.decision.kind).toBe('working');
    expect(jumped.clockJump).toBe(3 * 60 * MINUTE - TICK);
    const next = observe(run, inputOf(2 * TICK + 3 * 60 * MINUTE), LIMITS, jumped.memory);
    expect(next.clockJump).toBeUndefined();
    const backwards = observe(run, inputOf(-MINUTE), LIMITS, next.memory);
    expect(backwards.clockJump).toBeLessThan(0);
    const plain = observe(run, inputOf(TICK + 3 * 60 * MINUTE), LIMITS, memoryOf(run, START));
    expect(plain.decision).toStrictEqual({ kind: 'stuck', cause: 'silent-run' });
  });

  it('[ADWA-36] an unknown status over a clock jump of 3 hours stays alive, because the jump shifts the time of the status too (exceptional)', () => {
    const run = runOf();
    const slept = 3 * 60 * MINUTE;
    const first = observe(
      run,
      statusInput(TICK, 'unknown', { mono: 1000 }),
      LIMITS,
      memoryOf(run, START),
    );
    const jumped = observe(
      run,
      statusInput(TICK + slept + TICK, 'unknown', { mono: 1000 + TICK }),
      LIMITS,
      first.memory,
    );
    expect(jumped.decision.kind).toBe('working');
    expect(jumped.memory.statusSince).toBe(first.memory.statusSince + slept);
    const later = observe(
      run,
      statusInput(TICK + slept + TICK + LIMITS.silence + MINUTE, 'unknown', {
        mono: 1000 + TICK + LIMITS.silence + MINUTE,
      }),
      LIMITS,
      jumped.memory,
    );
    expect(later.decision).toStrictEqual({ kind: 'stuck', cause: 'unknown-state' });
  });

  it('[ADWA-37] a tick that is 60 s late while the monotonic clock ran along moves no timer and reports no jump (valid)', () => {
    const run = runOf();
    const first = observe(run, inputOf(TICK, { mono: 1000 }), LIMITS, memoryOf(run, START));
    const late = observe(run, inputOf(TICK + 60 * SECOND, { mono: 61_000 }), LIMITS, first.memory);
    expect(late.clockJump).toBeUndefined();
    expect(late.memory.screenChangedAt).toBe(first.memory.screenChangedAt);
    expect(late.memory.progressAt).toBe(first.memory.progressAt);
    expect(late.memory.statusSince).toBe(first.memory.statusSince);
    expect(late.memory.monoAt).toBe(61_000);
  });

  it('[ADWA-38] a sleep of 3 hours that the monotonic clock did not count shifts every timer by the sleep, the nudge time too (exceptional)', () => {
    const run = runOf();
    const first = observe(run, inputOf(TICK, { mono: 1000 }), LIMITS, memoryOf(run, START));
    const nudged = { ...first.memory, nudgedAt: START + TICK };
    const slept = 3 * 60 * MINUTE;
    const woke = observe(run, inputOf(TICK + slept + TICK, { mono: 1000 + TICK }), LIMITS, nudged);
    expect(woke.clockJump).toBe(slept);
    expect(woke.memory.nudgedAt).toBe(START + TICK + slept);
    expect(woke.memory.statusSince).toBe(first.memory.statusSince + slept);
    expect(woke.memory.screenChangedAt).toBe(first.memory.screenChangedAt + slept);
    const back = observe(run, inputOf(TICK, { mono: 1000 + 2 * TICK }), LIMITS, woke.memory);
    expect(back.clockJump).toBeLessThan(0);
  });

  it('[ADWA-39] without a monotonic reading the old wall rule still decides (valid)', () => {
    const run = runOf();
    const first = observe(run, inputOf(TICK), LIMITS, memoryOf(run, START));
    const plain = observe(run, inputOf(TICK + 60 * SECOND), LIMITS, first.memory);
    expect(plain.clockJump).toBe(60 * SECOND - TICK);
  });
});
