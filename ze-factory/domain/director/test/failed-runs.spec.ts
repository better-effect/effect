import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  ITEM_FAILURE_WINDOW_MS,
  holdPolicyOf,
  isoOf,
  startedHold,
} from '@better-effect/zf-model';
import type { EndReason, HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import {
  SAMPLE_TIME,
  sampleLimits,
  sampleRun,
  sampleSlot,
  sampleState,
  samplePlan,
} from '@better-effect/zf-testkit';
import { breakerHolds, failedRunsCountOf } from '../src/breakers.ts';
import { afterRun } from '../src/finish-state.ts';
import { settleEnd } from '../src/holds.ts';
import { startStateOf } from '../src/loop-start.ts';
import { exitCodeOf, stopKind } from '../src/stop-policy.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const BREAKERS = DEFAULT_TUNING.breakers;
const LIMITS = sampleLimits();
const RESTART = { restart: true };

function ago(minutes: number): string {
  return isoOf(NOW - minutes * MINUTE);
}

function workers(count: number) {
  return Array.from({ length: count }, (_, index) =>
    sampleSlot({ slot: `w${String(index + 1)}`, agentId: `octo/mbp/w${String(index + 1)}` }),
  );
}

function hold(scope: HoldScope, cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(BREAKERS, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(NOW + 60 * MINUTE), ...patch };
}

function startsOf(slots: number, failed: number) {
  const state = sampleState({
    slots: workers(slots),
    counters: { runs: 0, prsOpened: 0, failedAt: Array.from({ length: failed }, () => ago(10)) },
  });
  return breakerHolds({ state, now: NOW, limits: LIMITS, breakers: BREAKERS });
}

async function stopped(driven: ReturnType<typeof drive>): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('failed-runs hold: unit tests generated from this BDD description: Given a runner with several worker slots and model failures in the window, When the breakers are read, a probe ends, a window passes or a person starts the runner, Then the count scales with the slots, the hold lifts by itself when the window holds fewer failures than the count, a good probe end lifts it and clears the failures, a start by a person clears the failures, and the end of a person or of a start that needs a person counts as no failure', () => {
  it('[ADFR-01] the count is the base for each 4 worker slots, rounded up, and never below the slot limit (valid, exceptional)', () => {
    expect(failedRunsCountOf(LIMITS, 4)).toBe(6);
    expect(failedRunsCountOf(LIMITS, 9)).toBe(14);
    expect(failedRunsCountOf(LIMITS, 8)).toBe(12);
    expect(failedRunsCountOf(LIMITS, 1)).toBe(3);
    expect(failedRunsCountOf(LIMITS, 0)).toBe(3);
  });

  it('[ADFR-02] seven failures hold a runner of 4 slots but not a runner of 9 slots (valid, invalid)', () => {
    expect(startsOf(4, 7).map((start) => start.cause)).toStrictEqual(['failed-runs']);
    expect(startsOf(9, 7)).toStrictEqual([]);
    expect(startsOf(9, 13)).toStrictEqual([]);
    expect(startsOf(9, 14).map((start) => start.cause)).toStrictEqual(['failed-runs']);
    expect(startsOf(4, 7)[0]?.clears).toBeUndefined();
  });

  it('[ADFR-03] a runner that already holds failed-runs starts no second record, so a probe is never reset (invalid)', () => {
    const state = sampleState({
      slots: workers(4),
      holds: [hold('runner', 'failed-runs', { probing: true })],
      counters: { runs: 0, prsOpened: 0, failedAt: Array.from({ length: 8 }, () => ago(5)) },
    });
    expect(breakerHolds({ state, now: NOW, limits: LIMITS, breakers: BREAKERS })).toStrictEqual([]);
  });

  it('[ADFR-04] the hold lifts by itself when the window holds fewer failures than the count, with no probe run (valid)', async () => {
    const failedAt = [29.8, 29.8, 29.8, 5, 5, 5].map(ago);
    const parts = build(
      {},
      sampleState({
        slots: workers(4),
        holds: [hold('runner', 'failed-runs')],
        counters: { runs: 0, prsOpened: 0, failedAt },
      }),
      undefined,
      RESTART,
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get()).length === 0, 12)).toBe(true);
    const lifted = parts.log.events.find((event) => event.event === 'hold-lifted');
    expect(lifted?.detail).toMatchObject({ cause: 'failed-runs', window: true });
    expect(parts.cell.get().counters.failedAt).toHaveLength(6);
    await stopped(driven);
  });

  it('[ADFR-05] the window passing lifts a probing hold at once while the probe run goes on (valid, exceptional)', async () => {
    const working = sampleSlot({
      slot: 'w1',
      agentId: 'octo/mbp/w1',
      phase: 'running',
      run: sampleRun(),
    });
    const parts = build(
      {},
      sampleState({
        slots: [working, ...workers(4).slice(1)],
        holds: [hold('runner', 'failed-runs', { probing: true })],
        counters: {
          runs: 0,
          prsOpened: 0,
          failedAt: [29.8, 29.8, 29.8, 29.8, 29.8, 29.8, 29.8].map(ago),
        },
      }),
      undefined,
      RESTART,
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get()).length === 0, 12)).toBe(true);
    expect(parts.cell.get().slots[0]?.run).not.toBeNull();
    await stopped(driven);
  });

  it('[ADFR-06] a good end of the probe run lifts the hold and clears the failures, a failed end keeps both (valid, invalid)', async () => {
    const seed = () =>
      build(
        {},
        sampleState({
          slots: workers(4),
          holds: [hold('runner', 'failed-runs', { probing: true })],
          counters: { runs: 0, prsOpened: 0, failedAt: Array.from({ length: 7 }, () => ago(5)) },
        }),
        undefined,
        RESTART,
      );
    const good = seed();
    await run(
      settleEnd(
        { state: good.cell, log: good.log, breakers: BREAKERS },
        { slot: 'w1', vendor: 'claude', class: 'none' },
        NOW,
      ),
    );
    expect(holdsOf(good.cell.get())).toHaveLength(0);
    expect(good.cell.get().counters.failedAt).toStrictEqual([]);
    const bad = seed();
    await run(
      settleEnd(
        { state: bad.cell, log: bad.log, breakers: BREAKERS },
        { slot: 'w1', vendor: 'claude', class: 'model' },
        NOW,
      ),
    );
    expect(holdsOf(bad.cell.get())[0]).toMatchObject({ attempt: 2, probing: false });
    expect(bad.cell.get().counters.failedAt).toHaveLength(7);
  });

  it('[ADFR-07] a probing hold with no end for the quiet time lifts and the failures clear, so the hold does not start again (exceptional)', async () => {
    const parts = build(
      {},
      sampleState({
        slots: workers(4),
        holds: [hold('runner', 'failed-runs')],
        counters: { runs: 0, prsOpened: 0, failedAt: Array.from({ length: 7 }, () => ago(2)) },
      }),
      undefined,
      RESTART,
    );
    const driven = drive(parts);
    expect(
      await driven.until(() => holdsOf(parts.cell.get()).some((record) => record.probing), 8),
    ).toBe(true);
    await run(
      parts.cell.update((state) => ({
        ...state,
        holds: holdsOf(state).map((record) => ({
          ...record,
          nextProbeAt: isoOf(parts.clock.now() - 31 * MINUTE),
        })),
      })),
    );
    await driven.until(() => false, 10);
    expect(holdsOf(parts.cell.get())).toHaveLength(0);
    expect(parts.log.events.some((event) => event.detail?.['quiet'] === true)).toBe(true);
    expect(parts.cell.get().counters.failedAt).toStrictEqual([]);
    await stopped(driven);
  });
});

function startOf(previous: ReturnType<typeof sampleState>, restart: boolean) {
  return startStateOf({
    plan: samplePlan(restart ? { restart: true } : {}),
    now: NOW + 5 * MINUTE,
    startSha: 'a',
    failureWindowMs: ITEM_FAILURE_WINDOW_MS,
    machine: 'mbp',
    prefix: 'mbp',
    previous,
  });
}

function previousOf() {
  return sampleState({
    slots: [sampleSlot({ failedInRow: 2 })],
    holds: [
      hold('runner', 'failed-runs'),
      hold('runner', 'tracker-down'),
      hold('slot:mbp-worker-1', 'model-failures'),
      hold('vendor:openai', 'provider-limited'),
    ],
    counters: { runs: 0, prsOpened: 0, failedAt: [ago(3), ago(4)] },
  });
}

describe('start by a person: unit tests generated from this BDD description: Given a state file with failed-runs, model failures of slots and an environment hold, When a person starts the runner or the supervisor restarts it, Then a start by a person clears the failures, the failed-runs hold and the slot parks of model failures and keeps the environment holds due at once, and a restart by the supervisor keeps all of them', () => {
  it('[ADFR-08] a start by a person clears failedAt, the failed-runs hold and the model-failures park, and keeps the environment hold due at once (valid)', () => {
    const kept = startOf(previousOf(), false);
    expect(kept.counters.failedAt).toStrictEqual([]);
    expect(kept.slots[0]?.failedInRow).toBe(0);
    const causes = (kept.holds ?? []).map((record) => `${record.scope} ${record.cause}`);
    expect(causes).toStrictEqual(['runner tracker-down', 'vendor:openai provider-limited']);
    expect(kept.holds?.[0]?.nextProbeAt).toBe(isoOf(NOW + 5 * MINUTE));
  });

  it('[ADFR-09] a restart by the supervisor keeps the failures, the failed-runs hold and the park (invalid)', () => {
    const kept = startOf(previousOf(), true);
    expect(kept.counters.failedAt).toHaveLength(2);
    const causes = (kept.holds ?? []).map((record) => record.cause);
    expect(causes).toStrictEqual([
      'failed-runs',
      'tracker-down',
      'model-failures',
      'provider-limited',
    ]);
    expect(kept.holds?.[0]).toMatchObject({ probing: false, nextProbeAt: isoOf(NOW + 5 * MINUTE) });
  });
});

describe('failure count of a run end: unit tests generated from this BDD description: Given a slot whose run ends as stopped by a person or as a start that needs a person, When the runner settles the end, Then the failures of the runner window, the failed runs in a row of the slot and the failures of the item stay as they were', () => {
  const state = () =>
    sampleState({
      slots: [sampleSlot({ failedInRow: 1, phase: 'running', run: sampleRun() })],
      counters: { runs: 0, prsOpened: 0, failedAt: [ago(3)] },
    });
  const end = (outcome: 'stopped' | 'failed', cause: string) => ({
    outcome,
    released: undefined,
    made: false,
    cause,
    kept: false,
    moved: false,
    stage: 'plan',
  });
  const after = (outcome: 'stopped' | 'failed', cause: string) =>
    afterRun(state(), 'mbp-worker-1', end(outcome, cause), NOW, 1_800_000, 300_000, 86_400_000, {
      runnerWindowMs: 1_800_000,
      environmentWindowMs: 1_800_000,
    });

  it('[ADFR-10] a run that a person stopped counts nowhere as a model failure (valid)', () => {
    const next = after('stopped', 'stopped-by-a-person');
    expect(next.counters.failedAt).toHaveLength(1);
    expect(next.slots[0]?.failedInRow).toBe(1);
    expect(next.cooldowns.every((cooldown) => cooldown.failures === 0)).toBe(true);
  });

  it('[ADFR-11] a start that needs a person counts nowhere as a model failure (exceptional)', () => {
    const next = after('failed', 'start-needs-person');
    expect(next.counters.failedAt).toHaveLength(1);
    expect(next.slots[0]?.failedInRow).toBe(1);
    expect(next.cooldowns.every((cooldown) => cooldown.failures === 0)).toBe(true);
  });

  it('[ADFR-12] a model failure counts once in the window and once in a row (valid)', () => {
    const next = after('failed', 'no-result');
    expect(next.counters.failedAt).toHaveLength(2);
    expect(next.slots[0]?.failedInRow).toBe(2);
  });
});

describe('stop by a person: unit tests generated from this BDD description: Given a runner with a hold and a stop file written by pnpm contribute --stop, When the loop drains, Then it ends with the reason drain and the exit code 0', () => {
  it('[ADFR-13] a stop file drain of a runner with a failed-runs hold ends with exit 0 and the reason drain (valid)', async () => {
    const parts = build(
      {
        stopKind,
        endAll: (input) => done({ exit: exitCodeOf(input.reason), endPosted: true, lines: [] }),
      },
      sampleState({
        slots: workers(4),
        holds: [hold('runner', 'failed-runs')],
        counters: { runs: 0, prsOpened: 0, failedAt: Array.from({ length: 7 }, () => ago(2)) },
      }),
      undefined,
      RESTART,
    );
    const driven = drive(parts);
    await driven.tick();
    await run(parts.files.stop.write('drain flag\n'));
    expect(await driven.until(() => driven.end() !== undefined, 20)).toBe(true);
    expect(driven.end()).toMatchObject({ exit: 0, reason: 'drain' });
  });

  it('[ADFR-14] only a breaker, an error and a crash give exit code 4, a drain and a stop now give 0 (exceptional)', () => {
    const calm: readonly EndReason[] = ['drain', 'now', 'once', 'cap'];
    const broken: readonly EndReason[] = ['breaker', 'error', 'crash'];
    expect(calm.map((reason) => exitCodeOf(reason))).toStrictEqual([0, 0, 0, 0]);
    expect(broken.map((reason) => exitCodeOf(reason))).toStrictEqual([4, 4, 4]);
  });
});
