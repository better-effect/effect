import { describe, expect, it } from '@rstest/core';
import { lintWith } from '../support/parse.ts';
import { COMPUTED_RACE, HELPER_RACE } from '../support/race-with-sleep-sources.ts';
const HELPER_RACE_MESSAGE =
  "`race([loadUser, sleepOp(5_000)])` is a hand-written timeout, so callers never see a `TimeoutLimitError`. Fix: Replace `race([loadUser, sleepOp(5_000)])` with `timeout(loadUser, 5_000)`. Add `TimeoutLimitError` to the op's `errors`";
const COMPUTED_RACE_MESSAGE =
  "`race([loadUser, nap])` is a hand-written timeout, so callers never see a `TimeoutLimitError`. Fix: Replace `race([loadUser, nap])` with `timeout(loadUser, …)`, with the same delay in place of `…`. Add `TimeoutLimitError` to the op's `errors`";
import { noRaceWithSleepRule } from '../../src/rules/no-race-with-sleep.ts';

describe('no-race-with-sleep report', () => {
  it('[NR-5318-09] [regression] the message names the race, the `timeout` call and the error to declare', () => {
    const found = lintWith(noRaceWithSleepRule, HELPER_RACE);
    expect(found.map((message) => message.message)).toStrictEqual([HELPER_RACE_MESSAGE]);
  });

  it('[NR-5318-10] [regression] the message of an unnamed delay asks for the same delay', () => {
    const found = lintWith(noRaceWithSleepRule, COMPUTED_RACE);
    expect(found.map((message) => message.message)).toStrictEqual([COMPUTED_RACE_MESSAGE]);
  });

  it('[NR-13] a report of either message has no fix and no suggestion', () => {
    const found = [HELPER_RACE, COMPUTED_RACE].flatMap((code) =>
      lintWith(noRaceWithSleepRule, code),
    );
    expect(
      found.map(({ messageId, fix, suggestions }) => ({ messageId, fix, suggestions })),
    ).toStrictEqual([
      { messageId: 'raceWithSleep', fix: undefined, suggestions: undefined },
      { messageId: 'raceWithUnnamedDelay', fix: undefined, suggestions: undefined },
    ]);
  });
});
