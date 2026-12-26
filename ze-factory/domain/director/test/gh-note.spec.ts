import { describe, expect, it } from '@rstest/core';
import type { Log, LogEvent, TrackerBudget } from '@better-effect/zf-ports';
import { GH_CALLS_EVERY_MS, claimsWait, newGhNote, noteGh } from '../src/gh-note.ts';
import type { GhNoteInput } from '../src/gh-note.ts';

const RESET = 1_800_000_000_000;

function logOf(events: LogEvent[]): Log {
  return {
    say: () => undefined,
    line: () => undefined,
    warn: () => undefined,
    event: (entry) => {
      events.push(entry);
    },
  };
}

function budgetOf(low: boolean, remaining = 400, resetAt = RESET): TrackerBudget {
  return { limit: 5000, remaining, resetAt, low };
}

function inputOf(events: LogEvent[], parts: Partial<GhNoteInput>): GhNoteInput {
  return {
    log: logOf(events),
    tick: 1,
    total: undefined,
    tally: undefined,
    budget: undefined,
    ...parts,
  };
}

describe('gh notes of a tick: unit tests generated from this BDD description: Given the gh counter, its tally and the budget of the tracker, When a tick ends, Then one gh-calls event carries the calls, the total, the count per kind, the 304 answers and the known budget, the budget events say low once per window and ok once on recovery, and one gh-write-lane event tells how long the writes waited', () => {
  it('[GHT-01] a tick with calls logs one gh-calls event with the kinds, the 304 count and the remaining budget (valid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    const tally = () => ({ kinds: { 'issues.get': 3, graphql: 1 }, notModified: 2 });
    noteGh(inputOf(events, { total: 4, tally, budget: budgetOf(false, 4200) }), memory);
    expect(events).toStrictEqual([
      {
        event: 'gh-calls',
        detail: {
          tick: 1,
          calls: 4,
          total: 4,
          kinds: { 'issues.get': 3, graphql: 1 },
          notModified: 2,
          remaining: 4200,
          limit: 5000,
          resetAt: RESET,
        },
      },
    ]);
  });

  it('[GHT-02] a tick with no new call logs nothing and does not drain the tally (invalid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    memory.seen = 9;
    let drained = 0;
    const tally = () => {
      drained += 1;
      return { kinds: {}, notModified: 0 };
    };
    noteGh(inputOf(events, { total: 9, tally }), memory);
    noteGh(inputOf(events, {}), memory);
    expect(events).toStrictEqual([]);
    expect(drained).toBe(0);
  });

  it('[GHT-03] a low budget is said once per window, ok once on recovery, and a new window may say low again (valid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    noteGh(inputOf(events, { budget: budgetOf(true) }), memory);
    noteGh(inputOf(events, { budget: budgetOf(true) }), memory);
    noteGh(inputOf(events, { budget: budgetOf(false) }), memory);
    noteGh(inputOf(events, { budget: budgetOf(true) }), memory);
    noteGh(inputOf(events, { budget: budgetOf(false) }), memory);
    noteGh(inputOf(events, { budget: budgetOf(true, 100, RESET + 3_600_000) }), memory);
    expect(events.map((entry) => entry.event)).toStrictEqual([
      'gh-budget-low',
      'gh-budget-ok',
      'gh-budget-low',
    ]);
  });

  it('[GHT-05] a tick in which a write waited or was refused logs one gh-write-lane event, and a tick with neither logs none (valid, invalid)', () => {
    const events: LogEvent[] = [];
    const lane = {
      writes: 3,
      waited: 2,
      waitedMs: 3000,
      longestMs: 2000,
      refused: 0,
      createsInHour: 9,
    };
    noteGh(inputOf(events, { tick: 4, lane }), newGhNote());
    noteGh(inputOf(events, { lane: { ...lane, waited: 0 } }), newGhNote());
    expect(events).toStrictEqual([{ event: 'gh-write-lane', detail: { tick: 4, ...lane } }]);
  });

  it('[GHT-04] a counter with no tally and no budget still logs the calls and the total only (exceptional)', () => {
    const events: LogEvent[] = [];
    noteGh(inputOf(events, { total: 2 }), newGhNote());
    expect(events).toStrictEqual([{ event: 'gh-calls', detail: { tick: 1, calls: 2, total: 2 } }]);
  });
});

describe('gh notes with the graphql budget: unit tests generated from this BDD description: Given a tracker budget that knows the core budget and also the remaining graphql budget, When a tick ends with calls, Then the gh-calls event carries remaining, limit and resetAt of the core budget and graphqlRemaining apart, and a budget with no graphql fact carries no graphqlRemaining key', () => {
  it('[GHRN-01] the graphql remaining count is its own key next to the core remaining count (valid)', () => {
    const events: LogEvent[] = [];
    const budget: TrackerBudget = { ...budgetOf(false, 261), graphqlRemaining: 3742 };
    noteGh(inputOf(events, { total: 2, budget }), newGhNote());
    expect(events[0]?.detail).toStrictEqual({
      tick: 1,
      calls: 2,
      total: 2,
      remaining: 261,
      limit: 5000,
      resetAt: RESET,
      graphqlRemaining: 3742,
    });
  });

  it('[GHRN-02] a budget with no graphql fact logs no graphqlRemaining key (invalid)', () => {
    const events: LogEvent[] = [];
    noteGh(inputOf(events, { total: 1, budget: budgetOf(false, 261) }), newGhNote());
    expect(Object.keys(events[0]?.detail ?? {})).not.toContain('graphqlRemaining');
  });
});

describe('the gh-calls event once a minute: unit tests generated from this BDD description: Given ticks that come faster than once a minute, When each tick notes the gh calls, Then the first one logs at once, the calls of the next minute are kept and logged in one event with nothing lost, the last note of the loop logs what is left, and the event carries the 304 answers per kind, the calls that the user sent for the App and the reset of the graphql budget', () => {
  it('[GHM-01] the calls between two events are summed and logged after one minute (valid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    let drained = 0;
    const tally = () => {
      drained += 1;
      return { kinds: { 'issues.get': 1 }, notModified: 0 };
    };
    noteGh(inputOf(events, { total: 2, tally, now: RESET }), memory);
    noteGh(inputOf(events, { total: 5, tally, now: RESET + 15_000 }), memory);
    noteGh(inputOf(events, { total: 9, tally, now: RESET + GH_CALLS_EVERY_MS - 1 }), memory);
    expect([events.length, drained]).toStrictEqual([1, 1]);
    noteGh(inputOf(events, { total: 9, tally, now: RESET + GH_CALLS_EVERY_MS }), memory);
    expect(events.map((entry) => entry.detail)).toMatchObject([
      { calls: 2, total: 2 },
      { calls: 7, total: 9 },
    ]);
  });

  it('[GHM-02] the last note logs the rest before the minute ends, and nothing when no call is left (exceptional)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    noteGh(inputOf(events, { total: 2, now: RESET }), memory);
    noteGh(inputOf(events, { total: 3, now: RESET + 1, last: true }), memory);
    noteGh(inputOf(events, { total: 3, now: RESET + 2, last: true }), memory);
    expect(events.map((entry) => entry.detail)).toMatchObject([{ calls: 2 }, { calls: 1 }]);
  });

  it('[GHM-03] a low budget is still said at once within the minute (invalid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    noteGh(inputOf(events, { total: 2, now: RESET }), memory);
    noteGh(inputOf(events, { total: 3, now: RESET + 1, budget: budgetOf(true) }), memory);
    expect(events.map((entry) => entry.event)).toStrictEqual(['gh-calls', 'gh-budget-low']);
  });

  it('[GHM-04] the event carries the 304 answers per kind, the calls that the user sent for the App and the reset of the graphql budget (valid)', () => {
    const events: LogEvent[] = [];
    const tally = () => ({
      kinds: { 'issues.get': 3 },
      notModified: 2,
      notModifiedKinds: { 'issues.get': 2 },
      userKinds: { 'pr.merge': 1 },
    });
    const budget = { ...budgetOf(false), graphqlRemaining: 9, graphqlResetAt: RESET + 5 };
    noteGh(inputOf(events, { total: 3, tally, budget }), newGhNote());
    expect(events[0]?.detail).toMatchObject({
      notModifiedKinds: { 'issues.get': 2 },
      userKinds: { 'pr.merge': 1 },
      graphqlRemaining: 9,
      graphqlResetAt: RESET + 5,
    });
  });
});

describe('the steps of a low budget: unit tests generated from this BDD description: Given a budget that falls step by step, When a tick ends, Then one gh-budget-low event names the step and what waits, in a fixed order, a deeper step says so once more, and two windows of one login whose resets are close give one event', () => {
  it('[GHST-01] each deeper step gives one event with what waits (valid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    const levels = ['slow', 'slow', 'no-claims', 'slow', 'first-only', 'ok'] as const;
    for (const level of levels) {
      noteGh(inputOf(events, { budget: { ...budgetOf(level !== 'ok'), level } }), memory);
    }
    expect(events.map((each) => [each.event, each.detail?.['waiting']])).toStrictEqual([
      ['gh-budget-low', ['low-value reads']],
      ['gh-budget-low', ['low-value reads', 'new claims']],
      ['gh-budget-low', ['low-value reads', 'new claims', 'every read that guards no write']],
      ['gh-budget-ok', undefined],
    ]);
  });

  it('[GHST-02] a second window with a reset 102 s later gives no second event (invalid)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    for (const resetAt of [RESET, RESET + 102_000, RESET]) {
      noteGh(inputOf(events, { budget: budgetOf(true, 400, resetAt) }), memory);
    }
    expect(events).toHaveLength(1);
  });

  it('[GHST-03] only no-claims and first-only hold the claims, and no budget holds nothing (exceptional)', () => {
    const at = (level: 'ok' | 'slow' | 'no-claims' | 'first-only') =>
      claimsWait({ ...budgetOf(true), level });
    expect([at('ok'), at('slow'), at('no-claims'), at('first-only')]).toStrictEqual([
      false,
      false,
      true,
      true,
    ]);
    expect([claimsWait(undefined), claimsWait(budgetOf(true))]).toStrictEqual([false, false]);
  });

  it('[GHST-04] a write lane that is shut holds the claims at any level and is in the gh-calls event, and an open lane does neither (valid, invalid)', () => {
    const open = budgetOf(false, 4000);
    expect(claimsWait({ ...open, level: 'ok', writesShutMs: 30_000 })).toBe(true);
    expect(claimsWait({ ...open, level: 'ok', writesShutMs: 0 })).toBe(false);
    const events: LogEvent[] = [];
    const tally = () => ({ kinds: { 'issues.get': 1 }, notModified: 0 });
    const budget = { ...open, writesShutMs: 30_000 };
    noteGh(inputOf(events, { total: 1, tally, budget }), newGhNote());
    noteGh(inputOf(events, { total: 1, tally, budget: open }), newGhNote());
    expect(events.map((each) => each.detail?.['writesShutMs'])).toStrictEqual([30_000, undefined]);
  });
});
