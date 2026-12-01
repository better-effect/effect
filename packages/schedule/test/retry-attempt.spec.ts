/*
@schedule @retry @attempt
Feature: schedule/retry-attempt
  As an application author
  I want a retried op to see which try it is
  So that it can log or adapt (DL-108: the op context counts attempts from 1; retry sets it)

  @DL-108
  Scenario: each retry sets the attempt on the op context
    Given an op that records ctx.attempt and fails with a typed failure on tries 1 and 2, then succeeds
    When it is retried with times: 5 and delay: 0
    Then the recorded attempts are 1, 2, 3

  @DL-108
  Scenario: a direct run of the retried op still starts at attempt 1
    Given the same op without retry
    When it runs
    Then it records attempt 1
Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are methods meant to be destructured by bodies */

import { NamedError, op, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';

class Flaky extends NamedError('Flaky')<{ n: number }> {}

describe('schedule/retry-attempt', () => {
  it('[DL-108] each retry sets the attempt on the op context', async () => {
    const seen: number[] = [];
    const flaky = op<{ errors: Flaky }>('flaky')(({ attempt, fail }) => {
      seen.push(attempt);
      if (attempt < 3) return fail(new Flaky({ n: attempt }));
      return Promise.resolve('done');
    });
    expect(await run(retry(flaky, { times: 5, delay: 0 }))).toEqual({ kind: 'ok', value: 'done' });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('[DL-108] a direct run of the op starts at attempt 1', async () => {
    const seen: number[] = [];
    const once = op('once')(({ attempt }) => {
      seen.push(attempt);
      return Promise.resolve(attempt);
    });
    expect(await run(once)).toEqual({ kind: 'ok', value: 1 });
    expect(seen).toEqual([1]);
  });
});
