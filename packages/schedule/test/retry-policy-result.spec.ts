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
    expect(started.clock.pending).toStrictEqual([]);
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
    expect(await afterFlush(0)).toStrictEqual(atOnce);
    expect(await afterFlush(-0)).toStrictEqual(atOnce);
    expect(await afterFlush(12.3)).toMatchObject({ settled: false, pending: [13], runs: 1 });
    expect(await afterFlush(undefined)).toStrictEqual({
      settled: true,
      pending: [],
      runs: 1,
      outcome: { kind: 'failure', error: DOWN },
    });
  });
});
