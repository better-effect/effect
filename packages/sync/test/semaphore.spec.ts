import { getEventListeners } from 'node:events';
import { causeOf, fakeClock, op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flush, onAbort } from '../../kernel/test/support/ops.ts';
import { rejectionOf, thrownBy } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Permit } from '../src/index.ts';
import { DEFAULT_PERMITS, semaphore } from '../src/index.ts';

const BAD_COUNTS: readonly unknown[] = Object.freeze([
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  2n,
  '2',
]);

const SWEEP_STEPS = 12;

function release(permit: Permit): void {
  permit[Symbol.dispose]();
}

async function note(order: number[], label: number, pending: Promise<Permit>): Promise<Permit> {
  const permit = await pending;
  order.push(label);
  return permit;
}

function expectRangeError(error: unknown, message: string): void {
  expect(error).toBeInstanceOf(RangeError);
  expect(String(error)).toBe(`RangeError: ${message}`);
}

function badCount(argument: string, value: unknown): string {
  return `semaphore: ${argument} must be a positive integer, got ${String(value)}`;
}

describe('sync/semaphore', () => {
  it('[B-Semaphore-coreconc04-01] a holder that asks again goes behind the earlier waiters', async () => {
    const clock = fakeClock();
    const sem = semaphore(1);
    const order: number[] = [];
    let tickets = 0;
    const hold = async (): Promise<void> => {
      const ticket = tickets;
      tickets += 1;
      using permit = await sem.acquire();
      expect(permit.permits).toBe(1);
      order.push(ticket);
      await clock.sleep(10);
    };
    const holder = async (): Promise<void> => {
      for (let round = 0; round < 3; round += 1) await hold();
    };
    const queued = async (delay: number): Promise<void> => {
      await clock.sleep(delay);
      await hold();
    };
    const ended = early(Promise.all([holder(), queued(1), queued(2), queued(3)]));
    for (let tick = 0; tick < 70; tick += 1) {
      await clock.advance(1);
      await flush();
    }
    await ended;
    expect(order).toStrictEqual([0, 1, 2, 3, 4, 5]);
  });

  it('[B-Semaphore-coreconc04-02] one release admits each waiter that fits, in order', async () => {
    const sem = semaphore(2);
    const held = await sem.acquire({ permits: 2 });
    const order: number[] = [];
    const first = note(order, 0, sem.acquire());
    const second = note(order, 1, sem.acquire());
    await flush();
    expect(order).toStrictEqual([]);
    release(held);
    await flush();
    expect(order).toStrictEqual([0, 1]);
    release(await first);
    release(await second);
    expect(sem.available).toBe(2);
  });

  it('[SEM-1] the third of three holders waits until a permit returns', async () => {
    const sem = semaphore(2);
    const first = await sem.acquire();
    const second = await sem.acquire();
    const third = sem.acquire();
    const waiting = settledProbe(third);
    await flush();
    expect([waiting.isDone(), sem.available]).toStrictEqual([false, 0]);
    release(first);
    const permit = await third;
    expect([Object.isFrozen(sem), Object.isFrozen(permit), sem.available]).toStrictEqual([
      true,
      true,
      0,
    ]);
    release(second);
    release(permit);
    expect(sem.available).toBe(2);
  });

  it('[SEM-2] a small request does not overtake a large one that came first', async () => {
    const sem = semaphore(2);
    const held = await sem.acquire();
    const order: number[] = [];
    const large = note(order, 2, sem.acquire({ permits: 2 }));
    const small = note(order, 1, sem.acquire());
    await flush();
    expect([order.length, sem.available]).toStrictEqual([0, 1]);
    release(held);
    await flush();
    expect(order).toStrictEqual([2]);
    release(await large);
    release(await small);
    expect([order, sem.available]).toStrictEqual([[2, 1], 2]);
  });

  it('[SEM-3] a capacity that is no positive integer throws a RangeError', async () => {
    for (const value of BAD_COUNTS) {
      const make = (): unknown => Reflect.apply(semaphore, undefined, [value]);
      expectRangeError(await thrownBy(make), badCount('capacity', value));
    }
    expect(semaphore(1).available).toBe(1);
  });

  it('[SEM-4] a permits count that is no positive integer rejects and takes nothing', async () => {
    const sem = semaphore(3);
    for (const value of BAD_COUNTS) {
      const pending: unknown = Reflect.apply(sem.acquire, undefined, [{ permits: value }]);
      expectRangeError(await rejectionOf(Promise.resolve(pending)), badCount('permits', value));
      expect(sem.available).toBe(3);
    }
  });

  it('[B-Semaphore-coreconc04-08] more permits than the capacity reject at once', async () => {
    const sem = semaphore(2);
    expectRangeError(
      await rejectionOf(sem.acquire({ permits: 3 })),
      'semaphore: permits must not exceed the capacity 2, got 3',
    );
    expect(sem.available).toBe(2);
    const all = await sem.acquire({ permits: 2 });
    expect([all.permits, sem.available]).toStrictEqual([2, 0]);
    release(all);
  });

  it('[SEM-5] the permit returns when the block ends or fails', async () => {
    const sem = semaphore(2);
    const boom = new Error('boom');
    const seen: number[] = [];
    const work = async (fails: boolean): Promise<void> => {
      using permit = await sem.acquire();
      seen.push(permit.permits, sem.available);
      await flush();
      if (fails) panic(boom);
    };
    await work(false);
    expect(sem.available).toBe(2);
    await expect(work(true)).rejects.toBe(boom);
    expect(sem.available).toBe(2);
    expect(seen).toStrictEqual([1, 1, 1, 1]);
  });

  it('[SEM-6] the permit returns when an abort ends the block', async () => {
    const sem = semaphore(1);
    const controller = abortController();
    const { signal } = controller;
    const reason = new Error('stop');
    const work = async (): Promise<void> => {
      using permit = await sem.acquire({ signal });
      expect(permit.permits).toBe(1);
      controller.abort(reason);
      expect(sem.available).toBe(0);
      signal.throwIfAborted();
    };
    await expect(work()).rejects.toBe(reason);
    expect(sem.available).toBe(1);
  });

  it('[B-TxSemaphore-coreconc05-07] a second dispose returns nothing more', async () => {
    const sem = semaphore(3);
    const first = await sem.acquire();
    const second = await sem.acquire();
    release(first);
    release(first);
    expect(sem.available).toBe(2);
    release(second);
    release(first);
    expect(sem.available).toBe(3);
  });

  it('[B-Semaphore-coreconc04-04] an abort before, during or after the wait leaks no permit', async () => {
    const reason = new Error('stop');
    const sem = semaphore(1);
    await expect(sem.acquire({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    expect(sem.available).toBe(1);
    const held = await sem.acquire();
    const queued = abortController();
    const dropped = sem.acquire({ signal: queued.signal });
    queued.abort(reason);
    await expect(dropped).rejects.toBe(reason);
    expect(getEventListeners(queued.signal, 'abort')).toStrictEqual([]);
    const granted = abortController();
    const late = sem.acquire({ signal: granted.signal });
    const next = sem.acquire();
    release(held);
    granted.abort(reason);
    await expect(late).rejects.toBe(reason);
    release(await next);
    expect(sem.available).toBe(1);
    for (let steps = 0; steps < SWEEP_STEPS; steps += 1) {
      const first = await sem.acquire();
      const swept = abortController();
      const pending = sem.acquire({ signal: swept.signal });
      release(first);
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      swept.abort(reason);
      const outcome = await run(op('swept')(async () => pending));
      expect(outcome.kind === 'ok' ? reason : causeOf(outcome)).toBe(reason);
      if (outcome.kind === 'ok') release(outcome.value);
      expect(sem.available).toBe(1);
    }
  });

  it('[SEM-7] an aborted large request lets the next one that fits through', async () => {
    const sem = semaphore(2);
    const held = await sem.acquire();
    const controller = abortController();
    const large = sem.acquire({ permits: 2, signal: controller.signal });
    const small = sem.acquire();
    const waiting = settledProbe(small);
    await flush();
    expect(waiting.isDone()).toBe(false);
    const reason = new Error('stop');
    controller.abort(reason);
    await expect(large).rejects.toBe(reason);
    release(await small);
    release(held);
    expect(sem.available).toBe(2);
  });

  it('[SEM-8] an abort after the acquire leaves the permit with its holder', async () => {
    const sem = semaphore(1);
    const controller = abortController();
    const permit = await sem.acquire({ signal: controller.signal });
    expect(getEventListeners(controller.signal, 'abort')).toStrictEqual([]);
    controller.abort(new Error('late'));
    expect(sem.available).toBe(0);
    release(permit);
    expect(sem.available).toBe(1);
  });

  it('[SEM-9] an abort wins when an earlier abort listener returns the permit', async () => {
    const sem = semaphore(1);
    const held = await sem.acquire();
    const controller = abortController();
    const reason = new Error('stop');
    onAbort(controller.signal, () => {
      release(held);
    });
    const waiting = sem.acquire({ signal: controller.signal });
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(sem.available).toBe(1);
  });

  it('[B-Semaphore-coreconc04-09] a larger capacity admits a larger request', async () => {
    const sem = semaphore(1);
    sem.resize(2);
    expect(sem.available).toBe(2);
    const both = await sem.acquire({ permits: 2 });
    expect([both.permits, sem.available]).toStrictEqual([2, 0]);
    release(both);
  });

  it('[SEM-10] a larger capacity admits the waiters that now fit, in order', async () => {
    const sem = semaphore(1);
    const held = await sem.acquire();
    const order: number[] = [];
    const waits = [1, 2, 3].map(async (label) => note(order, label, sem.acquire()));
    sem.resize(3);
    await flush();
    expect([order, sem.available]).toStrictEqual([[1, 2], 0]);
    release(held);
    for (const permit of await Promise.all(waits)) release(permit);
    expect([order, sem.available]).toStrictEqual([[1, 2, 3], 3]);
  });

  it('[SEM-11] a smaller capacity takes no permit back and admits nobody too early', async () => {
    const sem = semaphore(3);
    const two = await sem.acquire({ permits: 2 });
    const one = await sem.acquire();
    sem.resize(1);
    const next = sem.acquire();
    const waiting = settledProbe(next);
    release(one);
    await flush();
    expect([waiting.isDone(), sem.available]).toStrictEqual([false, 0]);
    release(two);
    release(await next);
    expect(sem.available).toBe(1);
  });

  it('[SEM-12] a waiting request above a smaller capacity keeps its place', async () => {
    const sem = semaphore(2);
    const held = await sem.acquire();
    const order: number[] = [];
    const large = note(order, 2, sem.acquire({ permits: 2 }));
    const small = note(order, 1, sem.acquire());
    sem.resize(1);
    release(held);
    await flush();
    expect([order, sem.available]).toStrictEqual([[], 1]);
    sem.resize(2);
    release(await large);
    release(await small);
    expect(order).toStrictEqual([2, 1]);
  });

  it('[SEM-13] a bad resize throws and keeps the capacity', async () => {
    const sem = semaphore(2);
    for (const value of BAD_COUNTS) {
      const resize = (): unknown => Reflect.apply(sem.resize, undefined, [value]);
      expectRangeError(await thrownBy(resize), badCount('capacity', value));
      expect(sem.available).toBe(2);
    }
  });

  it('[SEM-14] each option is read once and a throwing read takes nothing', async () => {
    const sem = semaphore(2);
    const { signal } = abortController();
    const reads: string[] = [];
    const permit = await sem.acquire({
      get permits(): number {
        reads.push('permits');
        return reads.length;
      },
      get signal(): AbortSignal {
        reads.push('signal');
        return signal;
      },
    });
    expect([reads, permit.permits]).toStrictEqual([['permits', 'signal'], 1]);
    release(permit);
    const boom = new Error('getter');
    const hostile = {
      get permits(): number {
        return panic(boom);
      },
    };
    await expect(sem.acquire(hostile)).rejects.toBe(boom);
    expect(sem.available).toBe(2);
  });

  it('[SEM-15] [regression] the default is one permit', () => {
    expect(DEFAULT_PERMITS).toBe(1);
  });
});
