/*
@schedule @retry @S-schedule-04 @DV-16 @DL-33
Feature: retry waits the larger of the Retry-After hint and the planned wait (S-schedule-04)
  As a caller of a service that says when to come back
  I want the hint of a failure to make the next wait longer and never shorter
  so that a retry neither ignores the service nor comes sooner than the spacing I asked for.
  The planned wait is the result of the policy, or the delay, or 0 when neither is given. A policy that
  returns undefined stops the retry, whatever the hint says. The hint is the retryAfter field of a typed
  failure, in milliseconds, a finite number of 0 or more, rounded up; anything else is no hint. The wait
  is the larger of the rounded planned wait and the hint, and a wait of 0 starts the next run at once.
  The behaviour comes from our own spec (ST-46), so no scenario has an upstream tag.

  Background:
    Given a fake clock and an AbortController
    And a retry is started with run, with that clock and the signal of that controller
    And after one flush of the queued tasks each case reads the pending sleeps of the clock and how often
    the op ran
    And unless a scenario says otherwise, the op fails once with the name "Throttled" and a retryAfter
    hint, then succeeds, and times is 1

  @valid
  Scenario: [RA-01] a hint shorter than the delay does not shorten the wait
    Given a delay of 250
    When the hint is 100, 0 or 100.2
    Then the first wait is 250 each time

  @valid
  Scenario: [RA-02] the larger of the policy result and the hint is waited
    Given a policy that returns 120.3 and a hint of 60
    Then the first wait is 121
    Given a policy that returns 100 and a hint of 700
    Then the first wait is 700

  @valid
  Scenario: [RA-03] the hint is waited when neither a delay nor a policy is given
    Given a hint of 1200
    Then one sleep of 1200 is pending and the op ran once
    When 1199 milliseconds pass
    Then the op still ran once
    When 1 more millisecond passes
    Then the op ran twice and the outcome is ok
    And a hint of 1200.2 gives a first wait of 1201

  @invalid
  Scenario: [RA-04] [regression] a hint that is not a finite number of 0 or more is ignored
    Given neither a delay nor a policy
    When the hint is the text "soon", -5, NaN or Infinity
    Then no sleep is pending and the op ran twice

  @exceptional
  Scenario: [RA-05] [regression] a policy that stops is not overruled by a hint
    Given a policy that returns undefined and a hint of 700
    Then no sleep is pending, the op ran once and the outcome is that failure

  @invalid
  Scenario: [RA-06] [regression] a value is never read as a hint
    Given an op that succeeds with a value whose retryAfter is 900, a retryIf that asks once for another
    run, and a delay of 250
    Then the first wait is 250

  @exceptional
  Scenario: [RA-07] the wait for a hint can be aborted
    Given an op that always fails with a hint of 1200, and neither a delay nor a policy
    Then one sleep of 1200 is pending
    When the signal of the caller aborts with "halt"
    Then the outcome is aborted with the reason "halt", no sleep is pending and the op ran once

Unit tests are generated from this BDD description.
*/

import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { RetryOptions } from '../src/index.ts';
import { driven, failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import type { Scripted } from './support/ops.ts';

const VALUE = 'done';
const DRIVE_STEP = 100_000;

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter?: unknown;
}

type Target = Scripted<string, Throttled>;
type Options = RetryOptions<string, Throttled>;

const throttled = (retryAfter: unknown): Throttled => ({ name: 'Throttled', retryAfter });

const failsOnce = (retryAfter: unknown): Target =>
  scripted<string, Throttled>(sequence([failWith(throttled(retryAfter)), succeed(VALUE)]));

/** Starts the retry on a fresh clock and lets it move as far as it can without time passing. */
async function start(target: Target, options: Options) {
  const clock = fakeClock();
  const controller = new AbortController();
  const outcome = run(retry(target.op, options), {}, { clock, signal: controller.signal });
  await flush();
  return { clock, controller, outcome, waits: [...clock.pending], runs: target.runs() };
}

/** The pending sleeps and the runs after the first flush, and the outcome once the clock was driven. */
async function firstWait(retryAfter: unknown, options: Options) {
  const started = await start(failsOnce(retryAfter), options);
  const outcome = await driven(started.clock, started.outcome, DRIVE_STEP);
  return { waits: started.waits, runs: started.runs, outcome };
}

describe('retry and the Retry-After hint', () => {
  it('[RA-01] a hint shorter than the delay does not shorten the wait', async () => {
    for (const retryAfter of [100, 0, 100.2]) {
      expect((await firstWait(retryAfter, { times: 1, delay: 250 })).waits).toEqual([250]);
    }
  });

  it('[RA-02] the larger of the policy result and the hint is waited', async () => {
    expect((await firstWait(60, { times: 1, policy: () => 120.3 })).waits).toEqual([121]);
    expect((await firstWait(700, { times: 1, policy: () => 100 })).waits).toEqual([700]);
  });

  it('[RA-03] the hint is waited when neither a delay nor a policy is given', async () => {
    const target = failsOnce(1200);
    const started = await start(target, { times: 1 });
    expect(started.waits).toEqual([1200]);
    expect(started.runs).toBe(1);
    await started.clock.advance(1199);
    expect(target.runs()).toBe(1);
    await started.clock.advance(1);
    expect(target.runs()).toBe(2);
    expect(await started.outcome).toEqual({ kind: 'ok', value: VALUE });
    expect((await firstWait(1200.2, { times: 1 })).waits).toEqual([1201]);
  });

  it('[RA-04] [regression] a hint that is not a finite number of 0 or more is ignored', async () => {
    for (const retryAfter of ['soon', -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const seen = await firstWait(retryAfter, { times: 1 });
      expect(seen).toEqual({ waits: [], runs: 2, outcome: { kind: 'ok', value: VALUE } });
    }
  });

  it('[RA-05] [regression] a policy that stops is not overruled by a hint', async () => {
    const seen = await firstWait(700, { times: 1, policy: () => undefined });
    expect(seen).toEqual({
      waits: [],
      runs: 1,
      outcome: { kind: 'failure', error: throttled(700) },
    });
  });

  it('[RA-06] [regression] a value is never read as a hint', async () => {
    const value = { retryAfter: 900 };
    const target = scripted<typeof value, never>(() => succeed(value));
    const clock = fakeClock();
    const retried = retry(target.op, { times: 1, delay: 250, retryIf: () => target.runs() === 1 });
    const outcome = run(retried, {}, { clock });
    await flush();
    expect(clock.pending).toEqual([250]);
    expect(await driven(clock, outcome, DRIVE_STEP)).toEqual({ kind: 'ok', value });
  });

  it('[RA-07] the wait for a hint can be aborted', async () => {
    const target = scripted<string, Throttled>(() => failWith(throttled(1200)));
    const started = await start(target, { times: 1 });
    expect(started.waits).toEqual([1200]);
    started.controller.abort('halt');
    expect(await started.outcome).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(started.clock.pending).toEqual([]);
    expect(target.runs()).toBe(1);
  });
});
