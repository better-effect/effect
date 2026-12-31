import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { TrackerError, DEFAULT_WAIT, withBudget, withReadBack } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { DEFAULT_RETRY } from '../src/limits.ts';

interface Counter {
  tries: number;
}

function recordingClock(): { readonly clock: Clock; readonly waits: number[] } {
  const waits: number[] = [];
  const clock: Clock = {
    now: () => 0,
    sleep: async (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
  return { clock, waits };
}

function failure(failureClass: FailureClass): TrackerError {
  return new TrackerError({
    message: `failed with ${failureClass}`,
    class: failureClass,
    status: undefined,
    write: true,
  });
}

function failsWith(counter: Counter, failureClass: FailureClass): Op<string, TrackerError> {
  return async () => {
    counter.tries += 1;
    return Promise.resolve(err(failure(failureClass)));
  };
}

function succeedsAt(counter: Counter, at: number): Op<string, TrackerError> {
  return async () => {
    counter.tries += 1;
    return Promise.resolve(counter.tries >= at ? ok('done') : err(failure('outage')));
  };
}

const INPUT = { budgets: DEFAULT_RETRY, wait: () => 0 };

describe('retry budget: unit tests generated from this BDD description: Given a tracker call that fails with a class, When it runs under the budget, Then it is tried at most the budget of its class, and a lost write is read back before a new try', () => {
  it('[ADR-01] an outage is tried 4 times in all, the first attempt included', async () => {
    const counter: Counter = { tries: 0 };
    const result = await run(withBudget(() => failsWith(counter, 'outage'), INPUT));
    expect(counter.tries).toBe(4);
    expect(result.kind).toBe('failure');
  });

  it('[ADR-02] a call that succeeds at its second try stops there', async () => {
    const counter: Counter = { tries: 0 };
    const result = await run(withBudget(() => succeedsAt(counter, 2), INPUT));
    expect(counter.tries).toBe(2);
    expect(result).toStrictEqual({ kind: 'ok', value: 'done' });
  });

  it('[ADR-03] a permission-denied call is tried once', async () => {
    const counter: Counter = { tries: 0 };
    const result = await run(withBudget(() => failsWith(counter, 'permission-denied'), INPUT));
    expect(counter.tries).toBe(1);
    expect(result.kind).toBe('failure');
  });

  it('[ADR-04] an ambiguous write that the read-back finds is not written a second time', async () => {
    const writes: Counter = { tries: 0 };
    const reads: Counter = { tries: 0 };
    const readBack = (): Op<string | undefined, TrackerError> => async () => {
      reads.tries += 1;
      return Promise.resolve(ok('landed'));
    };
    const result = await run(
      withReadBack(() => failsWith(writes, 'ambiguous-write'), readBack, INPUT),
    );
    expect(result).toStrictEqual({ kind: 'ok', value: 'landed' });
    expect([writes.tries, reads.tries]).toStrictEqual([1, 1]);
  });

  it('[ADR-05] the default wait is 1 s, then 2 s, on the clock of the run', async () => {
    const counter: Counter = { tries: 0 };
    const { clock, waits } = recordingClock();
    const budgets = { ...DEFAULT_RETRY, outage: 3 };
    await run(
      withBudget(() => failsWith(counter, 'outage'), { budgets, wait: DEFAULT_WAIT }),
      {},
      { clock },
    );
    expect(waits).toStrictEqual([1000, 2000]);
    expect(counter.tries).toBe(3);
  });

  it('[ADR-06] a read-back that finds nothing lets the budget of the class decide, and another class is not read back', async () => {
    const writes: Counter = { tries: 0 };
    const reads: Counter = { tries: 0 };
    const nothing = (): Op<string | undefined, TrackerError> => async () => {
      reads.tries += 1;
      return Promise.resolve(ok(undefined));
    };
    const lost = await run(
      withReadBack(() => failsWith(writes, 'ambiguous-write'), nothing, INPUT),
    );
    expect(lost.kind).toBe('failure');
    expect([writes.tries, reads.tries]).toStrictEqual([3, 3]);
    const other: Counter = { tries: 0 };
    await run(withReadBack(() => failsWith(other, 'permission-denied'), nothing, INPUT));
    expect([other.tries, reads.tries]).toStrictEqual([1, 3]);
  });

  it('[ADR-07] a call that the adapter refused before it was sent is not tried again and does not sleep (exceptional)', async () => {
    for (const refused of ['lane', 'paused', 'budget-low'] as const) {
      const counter: Counter = { tries: 0 };
      const { clock, waits } = recordingClock();
      const error = new TrackerError({
        message: 'not sent',
        class: 'rate-limited',
        status: undefined,
        write: true,
        retryAfterMs: 3_600_000,
        refused,
      });
      const make = (): Op<string, TrackerError> => async () => {
        counter.tries += 1;
        return Promise.resolve(err(error));
      };
      const input = { budgets: DEFAULT_RETRY, wait: DEFAULT_WAIT };
      expect(await run(withBudget(make, input), {}, { clock })).toStrictEqual(err(error));
      expect([counter.tries, waits]).toStrictEqual([1, []]);
    }
  });
});
