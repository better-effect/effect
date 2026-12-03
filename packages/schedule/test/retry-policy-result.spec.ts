/*
@schedule @retry @S-schedule-04 @DL-27
Feature: retry ends with a RangeError defect when a policy returns a negative, NaN or infinite wait (S-schedule-04)
  As an author of a retry policy
  I want a result that cannot be a wait to end the retry with a defect that says so
  so that a broken policy neither retries without a pause nor waits forever.
  The behaviour comes from our own spec (ST-46), so no scenario has an upstream tag.

  Background:
    Given a fake clock and an AbortController
    And a retry of the target op is started with run, with that clock and the signal of that controller
    And after one flush of the queued tasks each case reads the pending sleeps of the clock, whether the
    run has settled and how often the target ran
    And every case aborts its controllers when it ends
    And "the invalid-result defect" means: the outcome has the kind "defect", its defect is a RangeError
    and its message is exactly "retry needs a policy result of 0 or more milliseconds, or undefined to stop"

  @invalid
  Scenario: [PR-01] a negative policy result is the invalid-result defect after one run
    Given an op that always fails, times 3, a policy that returns -1 and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect
    And the same holds for a policy that returns -0.5

  @invalid
  Scenario: [PR-02] a NaN policy result is the invalid-result defect after one run
    Given an op that always fails, times 3, a policy that returns NaN and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect

  @invalid
  Scenario: [PR-03] an infinite policy result is the invalid-result defect and starts no sleep
    Given an op that always fails, times 3, a policy that returns Infinity and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect
    And the same holds for a policy that returns -Infinity

  @exceptional
  Scenario: [PR-04] a retryAfter hint does not rescue an invalid policy result
    Given an op that fails once with the name "Throttled" and retryAfter 700, times 1 and a policy that returns NaN
    Then the run has settled, no sleep of 700 or any other is pending and the op ran once
    And the outcome is the invalid-result defect

  @invalid
  Scenario: [PR-05] the policy result is checked after a successful run too
    Given an op that succeeds, times 1, a retryIf that always asks again and a policy that returns -1
    Then the run has settled, no sleep is pending and the op ran once
    And the outcome is the invalid-result defect

  @valid
  Scenario: [PR-06] [regression] zero, a fraction and undefined keep their behaviour
    Given an op that fails twice and then succeeds, and times 2
    When the policy returns 0
    Then the op runs three times, no sleep is pending and the outcome is ok
    And the same holds for a policy that returns -0
    When the policy returns 12.3
    Then after the first run exactly one sleep of 13 is pending
    When the policy returns undefined
    Then the op ran once and the outcome is the first failure

Unit tests are generated from this BDD description.
*/

import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { PolicyInfo, RetryOptions } from '../src/index.ts';
import { failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import type { Scripted } from './support/ops.ts';

const POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';
const VALUE = 'done';

interface Trouble {
  readonly name: 'Down' | 'Throttled';
  readonly retryAfter?: number;
}

const DOWN: Trouble = { name: 'Down' };
const THROTTLED: Trouble = { name: 'Throttled', retryAfter: 700 };

type Target = Scripted<string, Trouble>;
type Options = RetryOptions<string, Trouble>;

function alwaysDown(): Target {
  return scripted<string, Trouble>(() => failWith(DOWN));
}

function downTwice(): Target {
  return scripted<string, Trouble>(sequence([failWith(DOWN), failWith(DOWN), succeed(VALUE)]));
}

function start(target: Target, options: Options) {
  const clock = fakeClock();
  const controller = new AbortController();
  let done = false;
  const outcome = run(retry(target.op, options), {}, { clock, signal: controller.signal });
  void outcome.then(() => {
    done = true;
  });
  return {
    clock,
    outcome,
    settled: () => done,
    stop: () => {
      controller.abort();
    },
  };
}

/** Starts the retry, lets it move as far as it can without time passing, and checks the defect. */
async function expectInvalidResult(target: Target, options: Options): Promise<void> {
  const started = start(target, options);
  try {
    await flush();
    expect(started.settled()).toBe(true);
    expect(started.clock.pending).toEqual([]);
    expect(target.runs()).toBe(1);
    const outcome = await started.outcome;
    expect(outcome.kind).toBe('defect');
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(RangeError);
    expect(defect instanceof Error ? defect.message : undefined).toBe(POLICY_RESULT_MESSAGE);
  } finally {
    started.stop();
  }
}

/** The invalid-result defect for an op that always fails, with exactly one record for onAttempt. */
async function expectRefused(planned: number): Promise<void> {
  const records: PolicyInfo<Trouble, string>[] = [];
  await expectInvalidResult(alwaysDown(), {
    times: 3,
    policy: () => planned,
    onAttempt: (info) => {
      records.push(info);
    },
  });
  expect(records).toHaveLength(1);
}

/** The state of a retry of an op that fails twice, after one flush. */
async function afterFlush(planned: number | undefined) {
  const target = downTwice();
  const started = start(target, { times: 2, policy: () => planned });
  try {
    await flush();
    const settled = started.settled();
    const pending = [...started.clock.pending];
    const runs = target.runs();
    return { settled, pending, runs, outcome: settled ? await started.outcome : undefined };
  } finally {
    started.stop();
  }
}

describe('schedule/retry policy result', () => {
  it('[PR-01] a negative policy result is the invalid-result defect after one run', async () => {
    await expectRefused(-1);
    await expectRefused(-0.5);
  });

  it('[PR-02] a NaN policy result is the invalid-result defect after one run', async () => {
    await expectRefused(Number.NaN);
  });

  it('[PR-03] an infinite policy result is the invalid-result defect and starts no sleep', async () => {
    await expectRefused(Number.POSITIVE_INFINITY);
    await expectRefused(Number.NEGATIVE_INFINITY);
  });

  it('[PR-04] a retryAfter hint does not rescue an invalid policy result', async () => {
    const target = scripted<string, Trouble>(sequence([failWith(THROTTLED), succeed(VALUE)]));
    await expectInvalidResult(target, { times: 1, policy: () => Number.NaN });
  });

  it('[PR-05] the policy result is checked after a successful run too', async () => {
    const target = scripted<string, Trouble>(() => succeed(VALUE));
    await expectInvalidResult(target, { times: 1, retryIf: () => true, policy: () => -1 });
  });

  it('[PR-06] [regression] zero, a fraction and undefined keep their behaviour', async () => {
    const atOnce = { settled: true, pending: [], runs: 3, outcome: { kind: 'ok', value: VALUE } };
    expect(await afterFlush(0)).toEqual(atOnce);
    expect(await afterFlush(-0)).toEqual(atOnce);
    expect(await afterFlush(12.3)).toMatchObject({ settled: false, pending: [13], runs: 1 });
    expect(await afterFlush(undefined)).toEqual({
      settled: true,
      pending: [],
      runs: 1,
      outcome: { kind: 'failure', error: DOWN },
    });
  });
});
