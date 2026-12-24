import { describe, expect, it } from '@rstest/core';
import type { Log, LogEvent, TrackerBudget } from '@better-effect/zf-ports';
import { newGhNote, noteGh } from '../src/gh-note.ts';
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

describe('gh notes of a tick: unit tests generated from this BDD description: Given the gh counter, its tally and the budget of the tracker, When a tick ends, Then one gh-calls event carries the calls, the total, the count per kind, the 304 answers and the known budget, and the budget events say low once per window and ok once on recovery', () => {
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

describe('gh notes with purposes and the graphql reserve: unit tests generated from this BDD description: Given a tally that also holds the count per purpose and per refused purpose, and a budget that may name a low graphql budget, When a tick ends, Then the gh-calls event carries purposes and refused next to kinds, a tally with no refused call carries no refused key, and a low graphql budget is said as gh-budget-low with graphqlLow and ends with gh-budget-ok', () => {
  it('[GHPN-01] the gh-calls event carries the count per purpose and per refused purpose next to the kinds (valid)', () => {
    const events: LogEvent[] = [];
    const tally = () => ({
      kinds: { graphql: 3, 'issues.comments.patch': 1 },
      notModified: 0,
      purposes: { snapshot: 2, beat: 2 },
      refused: { 'sweep-log': 1 },
    });
    noteGh(inputOf(events, { total: 4, tally }), newGhNote());
    expect(events[0]?.detail).toStrictEqual({
      tick: 1,
      calls: 4,
      total: 4,
      kinds: { graphql: 3, 'issues.comments.patch': 1 },
      purposes: { snapshot: 2, beat: 2 },
      refused: { 'sweep-log': 1 },
      notModified: 0,
    });
  });

  it('[GHPN-02] a tally with no refused call and no purposes carries neither key (invalid)', () => {
    const events: LogEvent[] = [];
    const tally = () => ({ kinds: { graphql: 1 }, notModified: 0, purposes: { snapshot: 1 } });
    noteGh(inputOf(events, { total: 1, tally }), newGhNote());
    expect(Object.keys(events[0]?.detail ?? {})).not.toContain('refused');
    const bare: LogEvent[] = [];
    noteGh(inputOf(bare, { total: 1, tally: () => ({ kinds: {}, notModified: 0 }) }), newGhNote());
    expect(Object.keys(bare[0]?.detail ?? {})).not.toContain('purposes');
  });

  it('[GHPN-03] a low graphql budget with a fine core budget is said as gh-budget-low with graphqlLow, and as gh-budget-ok when it ends (valid, exceptional)', () => {
    const events: LogEvent[] = [];
    const memory = newGhNote();
    const low: TrackerBudget = {
      ...budgetOf(false, 4000),
      graphqlRemaining: 300,
      graphqlLow: true,
    };
    noteGh(inputOf(events, { budget: low }), memory);
    noteGh(inputOf(events, { budget: low }), memory);
    noteGh(
      inputOf(events, { budget: { ...budgetOf(false, 4000), graphqlRemaining: 5000 } }),
      memory,
    );
    expect(events.map((entry) => entry.event)).toStrictEqual(['gh-budget-low', 'gh-budget-ok']);
    expect(events[0]?.detail).toStrictEqual({
      remaining: 4000,
      limit: 5000,
      resetAt: RESET,
      graphqlRemaining: 300,
      graphqlLow: true,
    });
  });
});
