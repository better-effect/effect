import { describe, expect, it } from '@rstest/core';
import { endedOutcomeOf } from '../src/finish-ended.ts';

describe('outcome of the event run-ended: unit tests generated from this BDD description: Given a run that ended, When the route needed no model turn, moved nothing and released the item, Then the outcome is no-turn and not handed-off (ENDO-01); When a session worked or the runner itself moved the item, Then the outcome stays (ENDO-02); and When a run with no model turn failed, blocked or completed, Then that outcome stays (ENDO-03)', () => {
  it('[ENDO-01] a release with no model turn and no move is no hand-off (valid)', () => {
    expect(endedOutcomeOf({ made: true, moved: false, outcome: 'handed-off' })).toBe('no-turn');
  });

  it('[ENDO-02] a hand-off of a session and a move of the runner keep handed-off (invalid)', () => {
    for (const [made, moved] of [
      [false, false],
      [false, true],
      [true, true],
    ] as const) {
      expect(endedOutcomeOf({ made, moved, outcome: 'handed-off' })).toBe('handed-off');
    }
  });

  it('[ENDO-03] another outcome with no model turn is kept as it is (exceptional)', () => {
    for (const outcome of ['failed', 'blocked', 'completed', 'stopped'] as const) {
      expect(endedOutcomeOf({ made: true, moved: false, outcome })).toBe(outcome);
    }
  });
});
