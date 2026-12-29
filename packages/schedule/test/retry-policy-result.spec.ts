import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { AttemptEvent, RetryOptions } from '../src/index.ts';
import { failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import type { Scripted } from './support/ops.ts';
import { abortable } from './support/retry.ts';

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

function isPendingMethod(value: unknown): value is () => unknown {
  return typeof value === 'function';
}

function pendingOf(clock: { readonly pending: unknown }): unknown {
  const pending = clock.pending;
  return isPendingMethod(pending) ? pending() : pending;
}

function alwaysDown(): Target {
  return scripted<string, Trouble>(() => failWith(DOWN));
}

function downTwice(): Target {
  return scripted<string, Trouble>(sequence([failWith(DOWN), failWith(DOWN), succeed(VALUE)]));
}

function start(target: Target, options: Options) {
  const clock = fakeClock();
  const host = abortable(retry(target.op, options), clock);
  let done = false;
  async function settle() {
    const result = await host.start();
    done = true;
    return result;
  }
  const outcome = settle();
  return {
    clock,
    outcome,
    settled: () => done,
    stop: () => {
      host.abort('test over');
    },
  };
}

async function expectInvalidResult(target: Target, options: Options): Promise<void> {
  const started = start(target, options);
  try {
    await flush();
    expect(started.settled()).toBe(true);
    expect(pendingOf(started.clock)).toEqual([]);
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

async function expectRefused(planned: number): Promise<void> {
  const events: AttemptEvent<string, Trouble>[] = [];
  await expectInvalidResult(alwaysDown(), {
    times: 3,
    policy: () => planned,
    onAttempt: (event) => {
      events.push(event);
    },
  });
  const position = { attempt: 1, step: 0, stepAttempt: 1 };
  expect(events).toStrictEqual([
    { kind: 'start', position },
    { kind: 'failure', position, error: DOWN, duration: 0, delay: undefined },
  ]);
}

async function afterFlush(planned: number | undefined) {
  const target = downTwice();
  const started = start(target, { times: 2, policy: () => planned });
  try {
    await flush();
    const settled = started.settled();
    const pending = pendingOf(started.clock);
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
