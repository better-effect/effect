import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { ITEM_FAILURE_WINDOW_MS, isoOf, skipWhyOf, traceClassOf } from '@better-effect/zf-model';
import type { Cooldown, DirectorState } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { afterRun } from '../src/finish.ts';
import { environmentCooldownMs } from '../src/finish-state.ts';
import type { AfterEnd } from '../src/finish-state.ts';

const SLOT = 'mbp-worker-1';
const HOUR = 3_600_000;
const END_WINDOWS = Object.freeze({ runnerWindowMs: 1_800_000, environmentWindowMs: 1_800_000 });
const NOW = Date.parse('2026-12-21T12:00:00Z');

function ran(state: DirectorState, issue: number): DirectorState {
  return {
    ...state,
    slots: state.slots.map((slot) => ({ ...slot, run: sampleRun({ issue }) })),
  };
}

function after(
  state: DirectorState,
  patch: Partial<AfterEnd>,
  now: number,
  issue: number = SAMPLE_ISSUE,
): DirectorState {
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
  return afterRun(
    ran(state, issue),
    SLOT,
    end,
    now,
    1_800_000,
    1,
    ITEM_FAILURE_WINDOW_MS,
    END_WINDOWS,
  );
}

function only(state: DirectorState): Cooldown {
  const [found] = state.cooldowns;
  return found ?? panic(new Error('the state has no cooldown'));
}

function start(): DirectorState {
  return sampleState({ slots: [sampleSlot()] });
}

describe('finish state of the cooldown: unit tests generated from this BDD description: Given run ends of one item with model, environment and good ends, in one or in two stages, at times that are near or far apart, When afterRun records each end, Then only a model end counts for the slot, the runner window and the item skip, an environment end adds to the environment list and gives a cooldown of 5 minutes that doubles up to 4 hours, an old or stage-moved count starts again at 1, a completed run clears the count, and the lists keep their window and their size, and an end by a fault of the host gives the item a cooldown and counts once for each item (FST-20, FST-21)', () => {
  it('[FST-01] two outage failures in two stages give a model count of 0, one environment count each and a cooldown of 5 minutes (valid)', () => {
    const first = after(start(), { cause: 'outage', stage: 'red' }, NOW);
    const second = after(first, { cause: 'outage', stage: 'green' }, NOW + HOUR);
    expect(only(second)).toStrictEqual({
      issue: SAMPLE_ISSUE,
      until: isoOf(NOW + HOUR + 300_000),
      why: 'outage',
      failures: 0,
      director: { count: 1, cause: 'outage', at: isoOf(NOW + HOUR), stage: 'green' },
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

  it('[FST-05] a director count with or with no time never skips the item (exceptional)', () => {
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
    expect(skipWhyOf(timed, { now: NOW, ms: ITEM_FAILURE_WINDOW_MS })).toBeUndefined();
  });

  it('[FST-06] ownership-unknown, continue-refused and gate-tool-fault are environment ends: they add to the environment list and one director count and no model count (valid, invalid)', () => {
    for (const cause of [
      'ownership-unknown: outage',
      'continue-refused: no run',
      'gate-tool-fault: preflight: crashed',
    ]) {
      const state = after(start(), { cause }, NOW);
      expect(only(state)).toMatchObject({ failures: 0, director: { count: 1, cause } });
      expect(state.counters.environmentEnds).toStrictEqual([{ at: isoOf(NOW), cause }]);
      expect(state.counters.failedAt).toStrictEqual([]);
    }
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

  it('[FST-08] a provider-wait failure sets the cooldown of an environment end with the trace class outage, and a pull-head-in-fork failure has the trace class needs-person and is an environment end that never counts as a model failure (valid, invalid)', () => {
    expect(only(after(start(), { cause: 'provider-wait' }, NOW))).toStrictEqual({
      issue: SAMPLE_ISSUE,
      until: isoOf(NOW + 300_000),
      why: 'provider-wait',
      failures: 0,
      director: { count: 1, cause: 'provider-wait', at: isoOf(NOW), stage: 'red' },
    });
    expect(traceClassOf('failed', 'provider-wait')).toBe('outage');
    const fork = after(start(), { cause: 'pull-head-in-fork: octo-fork/repo' }, NOW);
    expect(only(fork)).toMatchObject({ issue: SAMPLE_ISSUE, failures: 0 });
    expect(fork.counters.failedAt).toStrictEqual([]);
    expect(traceClassOf('failed', 'pull-head-in-fork: octo-fork/repo')).toBe('needs-person');
  });

  it('[FST-09] gate-tool-faults of two different items in a row count two over all slots, two of one item count one, and a good end sets the count back to 0 (valid, invalid, exceptional)', () => {
    const fault = { cause: 'gate-tool-fault: preflight: the program pnpm is not found' };
    const first = after(start(), fault, NOW, 7);
    expect(first.counters).toMatchObject({ gateFaultsInRow: 1, gateFaultIssue: 7 });
    const same = after(first, fault, NOW + 1, 7);
    expect(same.counters.gateFaultsInRow).toBe(1);
    const second = after(first, fault, NOW + 1, 9);
    expect(second.counters).toMatchObject({ gateFaultsInRow: 2, gateFaultIssue: 9 });
    const other = after(second, { cause: 'stale' }, NOW + 2, 9);
    expect(other.counters.gateFaultsInRow).toBe(2);
    const good = after(
      second,
      { outcome: 'completed', released: 'done', made: true, cause: undefined },
      NOW + 3,
    );
    expect(good.counters.gateFaultsInRow).toBe(0);
    expect(good.counters.gateFaultIssue).toBeUndefined();
  });

  it('[FST-10] a state that never saw a gate-tool-fault or an environment end gets no new counter field (valid)', () => {
    const plain = after(
      start(),
      { outcome: 'completed', released: 'done', made: true, cause: undefined },
      NOW,
    );
    expect(Object.keys(plain.counters)).toStrictEqual(['runs', 'prsOpened', 'failedAt']);
  });

  it('[FST-11] a model end adds one to the failed-in-row count of the slot and to failedAt (valid)', () => {
    const state = after(start(), { cause: 'no-result' }, NOW);
    expect(state.slots.map((slot) => slot.failedInRow)).toStrictEqual([1]);
    expect(state.counters.failedAt).toStrictEqual([isoOf(NOW)]);
    expect(state.counters.environmentEnds).toBeUndefined();
    expect(only(state)).toMatchObject({ failures: 1, until: isoOf(NOW + 1_800_000) });
  });

  it('[FST-12] an outage end adds to environmentEnds only, and leaves the slot count and failedAt alone (valid)', () => {
    const state = after(start(), { cause: 'outage' }, NOW);
    expect(state.slots.map((slot) => slot.failedInRow)).toStrictEqual([0]);
    expect(state.counters.failedAt).toStrictEqual([]);
    expect(state.counters.environmentEnds).toStrictEqual([{ at: isoOf(NOW), cause: 'outage' }]);
  });

  it('[FST-20] an end that stopped by a fault of the host gives the item the cooldown of an environment end, and a stop by a person gives none (valid, invalid)', () => {
    const cause = "infra-fault: worktree-add-failed: Unable to create 'index.lock'";
    const fault = { outcome: 'stopped', cause } as const;
    const first = after(start(), fault, NOW);
    expect(only(first)).toMatchObject({ until: isoOf(NOW + 300_000), failures: 0, why: cause });
    expect(only(after(first, fault, NOW + 1000)).until).toBe(isoOf(NOW + 1000 + 600_000));
    const person = after(start(), { outcome: 'stopped', cause: 'stopped-by-a-person' }, NOW);
    expect(person.cooldowns).toStrictEqual([]);
  });

  it('[FST-21] one item with a lasting fault of the host counts once in the window of the breaker, two items count twice, and an older end with no item stays (exceptional)', () => {
    const fault = { outcome: 'stopped', cause: 'infra-fault: no end' } as const;
    let state = after(start(), { cause: 'outage' }, NOW, 7);
    for (let at = 1; at <= 6; at += 1) state = after(state, fault, NOW + at, 7);
    state = after(state, fault, NOW + 7, 9);
    expect(state.counters.environmentEnds).toStrictEqual([
      { at: isoOf(NOW), cause: 'outage' },
      { at: isoOf(NOW + 6), cause: fault.cause, issue: 7 },
      { at: isoOf(NOW + 7), cause: fault.cause, issue: 9 },
    ]);
  });

  it('[FSTV-01] a provider-wait end gives the item its environment cooldown but is not added to environmentEnds, because the vendor hold handles it, and an outage end next to it is (valid, exceptional)', () => {
    const waited = after(start(), { cause: 'provider-wait' }, NOW);
    expect(waited.counters.environmentEnds).toBeUndefined();
    expect(waited.counters.failedAt).toStrictEqual([]);
    expect(only(waited)).toMatchObject({ director: { count: 1, cause: 'provider-wait' } });
    const mixed = after(waited, { cause: 'outage' }, NOW + 1000);
    expect(mixed.counters.environmentEnds).toStrictEqual([
      { at: isoOf(NOW + 1000), cause: 'outage' },
    ]);
  });

  it('[FSTV-02] the ends of two items with a dead session are not added to environmentEnds, so they start no runner hold, and count as no model failure (invalid)', () => {
    const one = after(start(), { cause: 'agent-error' }, NOW, 7);
    const two = after(one, { cause: 'agent-error' }, NOW + 1000, 9);
    expect(two.counters.environmentEnds).toBeUndefined();
    expect(two.counters.failedAt).toStrictEqual([]);
    expect(two.cooldowns.map((each) => each.director?.cause)).toContain('agent-error');
  });

  it('[FST-13] the environment ends of one item give cooldowns of 5, 10 and 20 minutes, and never more than 4 hours (valid)', () => {
    const first = after(start(), { cause: 'outage' }, NOW);
    const second = after(first, { cause: 'outage' }, NOW + HOUR);
    const third = after(second, { cause: 'outage' }, NOW + 2 * HOUR);
    expect([first, second, third].map((state) => only(state).until)).toStrictEqual([
      isoOf(NOW + 300_000),
      isoOf(NOW + HOUR + 600_000),
      isoOf(NOW + 2 * HOUR + 1_200_000),
    ]);
    const counts = [1, 2, 3, 4, 6, 7, 1000];
    expect(counts.map((count) => environmentCooldownMs(count))).toStrictEqual([
      300_000, 600_000, 1_200_000, 2_400_000, 9_600_000, 14_400_000, 14_400_000,
    ]);
    expect(
      skipWhyOf(only(third), { now: NOW + 3 * HOUR, ms: ITEM_FAILURE_WINDOW_MS }),
    ).toBeUndefined();
  });

  it('[FST-14] a cause that no list knows is a model end (invalid)', () => {
    const state = after(start(), { cause: 'zzz some new text' }, NOW);
    expect(state.counters.failedAt).toStrictEqual([isoOf(NOW)]);
    expect(state.counters.environmentEnds).toBeUndefined();
    expect(only(state)).toMatchObject({ failures: 1 });
  });

  it('[FST-15] a stamp in the future counts as now, so the entry stays until its own time plus the window has passed (exceptional)', () => {
    const future = isoOf(NOW + 5 * HOUR);
    const seeded: DirectorState = {
      ...start(),
      counters: {
        ...start().counters,
        failedAt: [future],
        environmentEnds: [{ at: future, cause: 'outage' }],
      },
    };
    const state = after(seeded, { cause: 'no-result' }, NOW);
    expect(state.counters.failedAt).toStrictEqual([future, isoOf(NOW)]);
    expect(state.counters.environmentEnds).toStrictEqual([{ at: future, cause: 'outage' }]);
    const passed = after(seeded, { cause: 'no-result' }, NOW + 6 * HOUR);
    expect(passed.counters.failedAt).toStrictEqual([isoOf(NOW + 6 * HOUR)]);
    expect(passed.counters.environmentEnds).toStrictEqual([]);
  });

  it('[FST-16] 600 environment ends keep the newest 500 (exceptional)', () => {
    const entries = Array.from({ length: 600 }, (_, at) => ({
      at: isoOf(NOW - 600_000 + at),
      cause: `outage-${String(at)}`,
    }));
    const seeded: DirectorState = {
      ...start(),
      counters: { ...start().counters, environmentEnds: entries },
    };
    const state = after(seeded, { cause: 'outage' }, NOW);
    const kept = state.counters.environmentEnds ?? [];
    expect(kept).toHaveLength(500);
    expect(kept.at(-1)).toStrictEqual({ at: isoOf(NOW), cause: 'outage' });
    expect(kept.at(0)?.cause).toBe('outage-101');
  });

  it('[FST-17] entries older than their window and entries with no date are dropped when an end is added (exceptional)', () => {
    const seeded: DirectorState = {
      ...start(),
      counters: {
        ...start().counters,
        failedAt: [isoOf(NOW - 2 * HOUR), 'not a date', isoOf(NOW - 60_000)],
        environmentEnds: [
          { at: isoOf(NOW - 2 * HOUR), cause: 'outage' },
          { at: 'not a date', cause: 'outage' },
          { at: isoOf(NOW - 60_000), cause: 'stale' },
        ],
      },
    };
    const state = after(seeded, { cause: 'no-result' }, NOW);
    expect(state.counters.failedAt).toStrictEqual([isoOf(NOW - 60_000), isoOf(NOW)]);
    expect(state.counters.environmentEnds).toStrictEqual([
      { at: isoOf(NOW - 60_000), cause: 'stale' },
    ]);
  });

  it('[FST-18] a cap cut counts for the item and neither for the slot nor for the runner window, and a stop by a person counts nowhere (valid, invalid)', () => {
    const cut = after(start(), { outcome: 'stopped', cause: 'cap-drain-timeout' }, NOW);
    expect(only(cut)).toMatchObject({ failures: 1 });
    expect(cut.slots.map((slot) => slot.failedInRow)).toStrictEqual([0]);
    expect(cut.counters.failedAt).toStrictEqual([]);
    const person = after(start(), { outcome: 'stopped', cause: 'stopped-by-a-person' }, NOW);
    expect(person.cooldowns).toStrictEqual([]);
    expect(person.counters).toStrictEqual(start().counters);
  });

  it('[FST-19] a completed end that moved a stage wakes every other free worker slot (valid)', () => {
    const later = isoOf(NOW + HOUR);
    const state = sampleState({
      slots: [
        sampleSlot({ slot: SLOT, run: sampleRun({ issue: SAMPLE_ISSUE }) }),
        sampleSlot({ slot: 'mbp-worker-2', phase: 'free', run: null, nextPickAt: later }),
        sampleSlot({ slot: 'mbp-worker-3', phase: 'free', run: null, nextPickAt: null }),
      ],
    });
    const end: AfterEnd = {
      outcome: 'handed-off',
      released: 'handoff',
      made: false,
      cause: undefined,
      kept: false,
      moved: true,
      stage: 'red',
    };
    const next = afterRun(state, SLOT, end, NOW, 1_800_000, 1, ITEM_FAILURE_WINDOW_MS, END_WINDOWS);
    expect(next.slots.map((slot) => slot.nextPickAt)).toStrictEqual([null, isoOf(NOW), isoOf(NOW)]);
  });

  it('[FST-20] a failed end, and an end that moved nothing, wake nothing (invalid)', () => {
    const later = isoOf(NOW + HOUR);
    const state = sampleState({
      slots: [
        sampleSlot({ slot: SLOT, run: sampleRun({ issue: SAMPLE_ISSUE }) }),
        sampleSlot({ slot: 'mbp-worker-2', phase: 'free', run: null, nextPickAt: later }),
      ],
    });
    const base: AfterEnd = {
      outcome: 'completed',
      released: 'done',
      made: false,
      cause: undefined,
      kept: false,
      moved: false,
      stage: 'red',
    };
    const args = [NOW, 1_800_000, 1, ITEM_FAILURE_WINDOW_MS, END_WINDOWS] as const;
    const unmoved = afterRun(state, SLOT, base, ...args);
    const failed = afterRun(state, SLOT, { ...base, moved: true, outcome: 'failed' }, ...args);
    expect(unmoved.slots[1]?.nextPickAt).toBe(later);
    expect(failed.slots[1]?.nextPickAt).toBe(later);
  });

  it('[FST-21] a slot with a run, a retired job slot and an already due slot are not touched (exceptional)', () => {
    const due = isoOf(NOW - HOUR);
    const state = sampleState({
      slots: [
        sampleSlot({ slot: SLOT, run: sampleRun({ issue: SAMPLE_ISSUE }) }),
        sampleSlot({
          slot: 'mbp-worker-2',
          phase: 'running',
          run: sampleRun({ issue: 9 }),
          nextPickAt: isoOf(NOW + HOUR),
        }),
        sampleSlot({ slot: 'mbp-worker-3', phase: 'free', run: null, nextPickAt: due }),
      ],
    });
    const end: AfterEnd = {
      outcome: 'completed',
      released: 'done',
      made: false,
      cause: undefined,
      kept: false,
      moved: true,
      stage: 'red',
    };
    const next = afterRun(state, SLOT, end, NOW, 1_800_000, 1, ITEM_FAILURE_WINDOW_MS, END_WINDOWS);
    expect(next.slots[1]?.nextPickAt).toBe(isoOf(NOW + HOUR));
    expect(next.slots[2]?.nextPickAt).toBe(due);
  });

  it('[FST-22] a waiting end that moved no label, from a model or from a made result, sets an item cooldown of 5 minutes with no failure, and a waiting end of a model that moved the label sets none (valid, invalid)', () => {
    const waiting = { outcome: 'handed-off', released: 'waiting', cause: undefined } as const;
    for (const made of [false, true]) {
      const next = after(start(), { ...waiting, made, stage: 'code-review' }, NOW);
      expect(only(next)).toStrictEqual({
        issue: SAMPLE_ISSUE,
        until: isoOf(NOW + 300_000),
        why: 'handed-off',
        failures: 0,
      });
    }
    const moved = after(
      start(),
      { ...waiting, made: false, moved: true, stage: 'code-review' },
      NOW,
    );
    expect(moved.cooldowns).toStrictEqual([]);
  });

  it('[FST-23] repeated waiting ends of one item never add a model failure, so the item is never skipped for failures (exceptional)', () => {
    let state = start();
    for (let again = 0; again < 4; again += 1) {
      state = after(
        state,
        {
          outcome: 'handed-off',
          released: 'waiting',
          made: true,
          cause: undefined,
          stage: 'code-review',
        },
        NOW + again * HOUR,
      );
    }
    expect(only(state).failures).toBe(0);
    expect(
      skipWhyOf(only(state), { now: NOW + 5 * HOUR, ms: ITEM_FAILURE_WINDOW_MS }),
    ).toBeUndefined();
  });

  it('[FST-24] an end of a plan review or red review run that moved no label sets the item cooldown, so the repair of a lost swap is not taken again at once, and a moved label sets none (valid, invalid)', () => {
    for (const stage of ['plan-review', 'red-review']) {
      const unmoved = after(
        start(),
        { outcome: 'handed-off', released: 'handoff', made: false, cause: undefined, stage },
        NOW,
      );
      expect(only(unmoved)).toMatchObject({ until: isoOf(NOW + 1_800_000), failures: 0 });
      const blocked = after(
        start(),
        { outcome: 'blocked', released: 'blocked', made: false, cause: undefined, stage },
        NOW,
      );
      expect(only(blocked).until).toBe(isoOf(NOW + 1_800_000));
      const moved = after(
        start(),
        {
          outcome: 'handed-off',
          released: 'handoff',
          made: false,
          cause: undefined,
          moved: true,
          stage,
        },
        NOW,
      );
      expect(moved.cooldowns).toStrictEqual([]);
    }
  });

  it('[FST-25] a waiting end gives the item cooldown when that is shorter than 5 minutes, and a handoff, a blocked end and a failed end with the reason waiting keep the full cooldown (valid, invalid, exceptional)', () => {
    const waiting = { outcome: 'handed-off', released: 'waiting', cause: undefined } as const;
    const end: AfterEnd = {
      outcome: 'handed-off',
      released: 'waiting',
      made: false,
      cause: undefined,
      kept: false,
      moved: false,
      stage: 'merge',
    };
    const short = afterRun(
      ran(start(), SAMPLE_ISSUE),
      SLOT,
      end,
      NOW,
      60_000,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    expect(only(short).until).toBe(isoOf(NOW + 60_000));
    const longer = afterRun(
      ran(start(), SAMPLE_ISSUE),
      SLOT,
      end,
      NOW,
      14_400_000,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    expect(only(longer).until).toBe(isoOf(NOW + 300_000));
    const handoff = after(start(), { ...waiting, released: 'handoff', stage: 'merge' }, NOW);
    expect(only(handoff).until).toBe(isoOf(NOW + 1_800_000));
    const blocked = after(
      start(),
      { outcome: 'blocked', released: 'waiting', cause: undefined, stage: 'merge' },
      NOW,
    );
    expect(only(blocked).until).toBe(isoOf(NOW + 1_800_000));
    const failed = after(
      start(),
      { outcome: 'failed', released: 'waiting', cause: undefined, stage: 'merge' },
      NOW,
    );
    expect(only(failed).until).toBe(isoOf(NOW + 1_800_000));
  });
});
