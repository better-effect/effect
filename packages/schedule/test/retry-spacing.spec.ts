import { run, unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { RetryDelay, RetryOptions } from '../src/index.ts';
import type { Spacing } from '../src/retry.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';
import { failWith, scripted, sequence } from './support/ops.ts';
import { fail } from './support/retry.ts';
import type { Fail } from './support/retry.ts';

const SPACING_MESSAGE = 'retry takes a delay or a policy, not both';
const TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';

function isOptions(value: unknown): value is RetryOptions<number, Fail> {
  return typeof value === 'object' && value !== null;
}

function untyped(value: unknown): RetryOptions<number, Fail> {
  return isOptions(value) ? value : unreachable('the options are an object');
}

function failing() {
  return scripted<number, Fail>(sequence([failWith(fail(1))]));
}

describe('schedule/retry delay or policy', () => {
  it('[RSO-01] a delay together with a policy is refused at the call', () => {
    const s = failing();
    typeOnly(() => [
      // @ts-expect-error -- delay and policy exclude each other
      retry(s.op, { delay: 5, policy: () => 0 }),
    ]);
    const both = untyped({ delay: 5, policy: () => 0 });
    expect(() => retry(s.op, both)).toThrow(new RangeError(SPACING_MESSAGE));
    expect(s.runs()).toBe(0);
  });

  it('[RSO-02] [regression] a delay alone and a policy alone are accepted', async () => {
    const delayed = failing();
    expect(await run(retry(delayed.op, { times: 1, delay: 0 }))).toEqual({
      kind: 'failure',
      error: fail(1),
    });
    expect(delayed.runs()).toBe(2);

    const planned = failing();
    expect(await run(retry(planned.op, { times: 1, policy: () => 0 }))).toEqual({
      kind: 'failure',
      error: fail(1),
    });
    expect(planned.runs()).toBe(2);
  });

  it('[RSO-03] [regression] a bad times is reported before the two spacing options', () => {
    const s = failing();
    const bad = untyped({ times: -1, delay: 5, policy: () => 0 });
    expect(() => retry(s.op, bad)).toThrow(new RangeError(TIMES_MESSAGE));
    expect(s.runs()).toBe(0);
  });

  it('[RSO-04] [regression] the spacing type is the shape of the kernel retry delay', () => {
    expectEqual<RetryDelay<Fail>, Spacing<Fail, unknown>>();
  });
});
