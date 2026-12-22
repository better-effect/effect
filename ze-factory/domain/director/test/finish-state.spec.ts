import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  ITEM_FAILURE_WINDOW_MS,
  isTransientCause,
  isoOf,
  skipWhyOf,
  traceClassOf,
} from '@better-effect/zf-model';
import type { Cooldown, DirectorState } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { afterRun } from '../src/finish.ts';
import type { AfterEnd } from '../src/finish-state.ts';

const SLOT = 'mbp-worker-1';
const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-21T12:00:00Z');

function ran(state: DirectorState): DirectorState {
  return {
    ...state,
    slots: state.slots.map((slot) => ({ ...slot, run: sampleRun({ issue: SAMPLE_ISSUE }) })),
  };
}

function after(state: DirectorState, patch: Partial<AfterEnd>, now: number): DirectorState {
  const end: AfterEnd = {
    outcome: 'failed',
    released: 'stopped',
    made: false,
    cause: 'start-exited',
    kept: false,
    moved: false,
    stage: 'red',
    ...patch,
  };
  return afterRun(ran(state), SLOT, end, now, 1_800_000, 1, ITEM_FAILURE_WINDOW_MS);
}

function only(state: DirectorState): Cooldown {
  const [found] = state.cooldowns;
  return found ?? panic(new Error('the state has no cooldown'));
}

function start(): DirectorState {
  return sampleState({ slots: [sampleSlot()] });
}

describe('finish state of the cooldown: unit tests generated from this BDD description: Given failed runs of one item with transient and recurring causes, in one or in two stages, at times that are near or far apart, When afterRun records each end, Then a transient cause sets the cooldown and adds no count, a recurring director cause counts inside the window and the stage, an old or stage-moved count starts again at 1, and a completed run clears the count', () => {
  it('[FST-01] two outage failures in two stages set the cooldown and no count (valid)', () => {
    const first = after(start(), { cause: 'outage', stage: 'red' }, NOW);
    const second = after(first, { cause: 'outage', stage: 'green' }, NOW + HOUR);
    expect(only(second)).toStrictEqual({
      issue: SAMPLE_ISSUE,
      until: isoOf(NOW + HOUR + 1_800_000),
      why: 'outage',
      failures: 0,
    });
  });

  it('[FST-02] two director failures more than 24 hours apart do not skip the item (valid)', () => {
    const first = after(start(), {}, NOW);
    const later = NOW + 25 * HOUR;
    const second = after(first, {}, later);
    expect(only(second).director).toStrictEqual({
      count: 1,
      cause: 'start-exited',
      at: isoOf(later),
      stage: 'red',
    });
    expect(
      skipWhyOf(only(second), { now: later + HOUR, ms: ITEM_FAILURE_WINDOW_MS }),
    ).toBeUndefined();
  });

  it('[FST-03] a completed run clears the director count (valid)', () => {
    const first = after(start(), {}, NOW);
    const done = after(
      first,
      { outcome: 'completed', released: 'done', made: true, cause: undefined },
      NOW + HOUR,
    );
    expect(only(done)).not.toHaveProperty('director');
  });

  it('[FST-04] a failed run in another stage starts the director count at 1 (valid)', () => {
    const first = after(after(start(), {}, NOW), {}, NOW + 1_000);
    expect(only(first).director?.count).toBe(2);
    const other = after(first, { stage: 'green' }, NOW + 2_000);
    expect(only(other).director).toStrictEqual({
      count: 1,
      cause: 'start-exited',
      at: isoOf(NOW + 2_000),
      stage: 'green',
    });
  });

  it('[FST-05] a director count with no time reads as 0 in the skip line (exceptional)', () => {
    const record: Cooldown = {
      issue: SAMPLE_ISSUE,
      until: isoOf(NOW),
      why: 'start-exited',
      failures: 0,
      director: { count: 2, cause: 'start-exited' },
    };
    expect(skipWhyOf(record, { now: NOW, ms: ITEM_FAILURE_WINDOW_MS })).toBeUndefined();
    const timed: Cooldown = {
      ...record,
      director: { count: 2, cause: 'start-exited', at: isoOf(NOW) },
    };
    expect(skipWhyOf(timed, { now: NOW, ms: ITEM_FAILURE_WINDOW_MS })).toBe(
      'the agent-director failed 2 times: start-exited',
    );
  });

  it('[FST-06] ownership-unknown, continue-refused and provider-wait are transient and add no count, and gate-tool-fault counts (valid, invalid)', () => {
    for (const cause of [
      'ownership-unknown: outage',
      'continue-refused: no run',
      'provider-wait',
    ]) {
      expect(isTransientCause(cause)).toBe(true);
      expect(only(after(start(), { cause }, NOW))).toMatchObject({ failures: 0 });
      expect(only(after(start(), { cause }, NOW))).not.toHaveProperty('director');
    }
    const fault = after(start(), { cause: 'gate-tool-fault: preflight: crashed' }, NOW);
    expect(only(fault).director?.count).toBe(1);
  });

  it('[FST-07] three failed runs with a transient cause leave the failed-in-row count of the slot at 0, and a model-side failure still counts (valid, invalid)', () => {
    let state = start();
    for (let run = 0; run < 3; run += 1) {
      state = after(state, { cause: 'outage' }, NOW + run * HOUR);
    }
    expect(state.slots.map((slot) => slot.failedInRow)).toStrictEqual([0]);
    const counted = after(after(state, { cause: 'no-result' }, NOW), { cause: 'no-result' }, NOW);
    expect(counted.slots.map((slot) => slot.failedInRow)).toStrictEqual([2]);
  });

  it('[FST-08] a provider-wait failure sets the cooldown with no count and the trace class outage, and a pull-head-in-fork failure counts as one failure of the item with the trace class needs-person (valid, invalid)', () => {
    expect(only(after(start(), { cause: 'provider-wait' }, NOW))).toStrictEqual({
      issue: SAMPLE_ISSUE,
      until: isoOf(NOW + 1_800_000),
      why: 'provider-wait',
      failures: 0,
    });
    expect(traceClassOf('failed', 'provider-wait')).toBe('outage');
    const fork = after(start(), { cause: 'pull-head-in-fork: octo-fork/repo' }, NOW);
    expect(only(fork)).toMatchObject({ issue: SAMPLE_ISSUE, failures: 1 });
    expect(traceClassOf('failed', 'pull-head-in-fork: octo-fork/repo')).toBe('needs-person');
  });

  it('[FST-09] two runs in a row that end as gate-tool-fault count two over all slots, and a run with another ending sets the count back to 0 (valid, exceptional)', () => {
    const fault = { cause: 'gate-tool-fault: preflight: the program pnpm is not found' };
    const first = after(start(), fault, NOW);
    expect(first.counters.gateFaultsInRow).toBe(1);
    const second = after(first, fault, NOW + 1);
    expect(second.counters.gateFaultsInRow).toBe(2);
    const other = after(second, { cause: 'stale' }, NOW + 2);
    expect(other.counters.gateFaultsInRow).toBe(0);
  });

  it('[FST-10] a state that never saw a gate-tool-fault gets no new counter field (valid)', () => {
    const plain = after(start(), { cause: 'stale' }, NOW);
    expect(Object.keys(plain.counters)).toStrictEqual(['runs', 'prsOpened', 'failedAt']);
  });
});
