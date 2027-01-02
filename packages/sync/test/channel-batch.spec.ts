import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel } from '../src/index.ts';
import { channel } from '../src/index.ts';
import { expectRangeError } from './support/channel.ts';

function minimumError(value: number): RangeError {
  return new RangeError(
    `channel: minimum must be a non-negative integer no greater than max, got ${String(value)}`,
  );
}

async function takeBetween(
  queue: Channel<number>,
  minimum: number,
  maximum: number,
): Promise<readonly number[]> {
  if (
    !Number.isInteger(minimum) ||
    minimum < 0 ||
    !Number.isInteger(maximum) ||
    maximum < 0 ||
    minimum > maximum
  ) {
    panic(minimumError(minimum));
  }
  if (minimum === 0) return queue.tryReceiveAll({ max: maximum });
  const taken: number[] = [];
  while (taken.length < minimum) {
    const next = await queue.receive();
    if (next === undefined) return taken;
    taken.push(next);
    const room = maximum - taken.length;
    if (room > 0) taken.push(...queue.tryReceiveAll({ max: room }));
  }
  return taken;
}

describe('sync/channel', () => {
  it('[B-Queue-coreconc03-13] a closed batch returns what is left and then nothing', async () => {
    const queue = channel<number>(2);
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.close()).toBe(true);
    await expect(takeBetween(queue, 5, 5)).resolves.toStrictEqual([1, 2]);
    await expect(takeBetween(queue, 5, 5)).resolves.toStrictEqual([]);
    await expect(queue.receive()).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-15] a batch stops at its bound and a later item still arrives', () => {
    const queue = channel<number>(3);
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.trySend(3)).toBe(true);
    expect(queue.tryReceiveAll({ max: 2 })).toStrictEqual([1, 2]);
    expect(queue.size).toBe(1);
    expect(queue.tryReceive()).toBe(3);
    expect(queue.trySend(99)).toBe(true);
    expect(queue.tryReceive()).toBe(99);
    expect(queue.size).toBe(0);
  });

  it('[B-Queue-coreconc03-11] a batch with a minimum waits until enough items arrive', async () => {
    const queue = channel<number>(4);
    expect(queue.trySend(1)).toBe(true);
    const pending = takeBetween(queue, 2, 3);
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.trySend(3)).toBe(true);
    await expect(pending).resolves.toStrictEqual([1, 2, 3]);

    const pairs = channel<number>(4);
    const producer = (async (): Promise<void> => {
      for (const value of [1, 2, 3, 4]) {
        expect(await pairs.send(value)).toBe(true);
      }
    })();
    await expect(takeBetween(pairs, 2, 2)).resolves.toStrictEqual([1, 2]);
    await expect(takeBetween(pairs, 2, 2)).resolves.toStrictEqual([3, 4]);
    await producer;
  });
});

describe('sync/channel part 2', () => {
  it('[B-TxQueue-coreconc05-06] a batch takes the buffer and a zero max takes nothing', () => {
    const five = channel<number>(5);
    for (const value of [1, 2, 3, 4, 5]) expect(five.trySend(value)).toBe(true);
    expect(five.tryReceiveAll()).toStrictEqual([1, 2, 3, 4, 5]);
    expect(five.size).toBe(0);

    const partial = channel<number>(5);
    for (const value of [1, 2, 3, 4, 5]) expect(partial.trySend(value)).toBe(true);
    expect(partial.tryReceiveAll({ max: 3 })).toStrictEqual([1, 2, 3]);
    expect(partial.size).toBe(2);

    const short = channel<number>(3);
    for (const value of [7, 8, 9]) expect(short.trySend(value)).toBe(true);
    expect(short.tryReceiveAll({ max: 10 })).toStrictEqual([7, 8, 9]);

    const held = channel<number>(3);
    for (const value of [7, 8, 9]) expect(held.trySend(value)).toBe(true);
    expect(held.tryReceiveAll({ max: 0 })).toStrictEqual([]);
    expect(held.tryReceiveAll()).toStrictEqual([7, 8, 9]);
  });

  it('[B-TxQueue-coreconc05-07] a bounded batch takes only the window that is ready', async () => {
    const eight = channel<number>(8);
    for (const value of [1, 2, 3, 4, 5, 6, 7, 8]) expect(eight.trySend(value)).toBe(true);
    await expect(takeBetween(eight, 2, 5)).resolves.toStrictEqual([1, 2, 3, 4, 5]);
    await expect(takeBetween(eight, 1, 10)).resolves.toStrictEqual([6, 7, 8]);
    expect(eight.size).toBe(0);

    const seven = channel<number>(7);
    for (const value of [1, 2, 3, 4, 5, 6, 7]) expect(seven.trySend(value)).toBe(true);
    await expect(takeBetween(seven, 3, 5)).resolves.toStrictEqual([1, 2, 3, 4, 5]);
    expect(seven.tryReceiveAll()).toStrictEqual([6, 7]);

    const three = channel<number>(3);
    for (const value of [1, 2, 3]) expect(three.trySend(value)).toBe(true);
    await expect(takeBetween(three, 3, 3)).resolves.toStrictEqual([1, 2, 3]);
  });

  it('[B-TxQueue-coreconc05-08] invalid bound takes nothing and zero does not wait', async () => {
    const queue = channel<number>(3);
    for (const value of [7, 8, 9]) expect(queue.trySend(value)).toBe(true);
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectRangeError(() => queue.tryReceiveAll({ max: value }), 'max');
      expect(queue.size).toBe(3);
    }
    await expect(takeBetween(queue, -1, 2)).rejects.toThrow(minimumError(-1));
    await expect(takeBetween(queue, 3, 1)).rejects.toThrow(minimumError(3));
    expect(queue.tryReceiveAll()).toStrictEqual([7, 8, 9]);

    const open = channel<number>(3);
    expect(open.trySend(7)).toBe(true);
    expect(open.trySend(8)).toBe(true);
    expect(open.trySend(9)).toBe(true);
    await expect(takeBetween(open, 0, 2)).resolves.toStrictEqual([7, 8]);
    expect(open.tryReceive()).toBe(9);
  });

  it('[B-TxQueue-coreconc05-09] a waiting batch takes the items sent in one turn', async () => {
    const queue = channel<number>(3);
    const pending = (async (): Promise<readonly number[]> => {
      const head = await queue.receive();
      return head === undefined ? [] : [head, ...queue.tryReceiveAll()];
    })();
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.trySend(3)).toBe(true);
    await expect(pending).resolves.toStrictEqual([1, 2, 3]);

    const rendezvous = channel<number>(0);
    const first = rendezvous.send(7);
    const second = rendezvous.send(8);
    expect(rendezvous.tryReceiveAll({ max: 1 })).toStrictEqual([7]);
    await expect(first).resolves.toBe(true);
    const secondProbe = settledProbe(second);
    await flush();
    expect(secondProbe.isDone()).toBe(false);
    expect(rendezvous.size).toBe(0);
    await expect(rendezvous.receive()).resolves.toBe(8);
    await expect(second).resolves.toBe(true);
  });

  it('[B-TxQueue-coreconc05-18] draining an open queue leaves it open', async () => {
    const queue = channel<number>(5);
    for (const value of [1, 2, 3, 4, 5]) expect(queue.trySend(value)).toBe(true);
    expect(queue.tryReceiveAll()).toStrictEqual([1, 2, 3, 4, 5]);
    expect(queue.tryReceiveAll()).toStrictEqual([]);
    expect(queue.closed).toBe(false);
    await expect(queue.send(42)).resolves.toBe(true);
    expect(queue.size).toBe(1);
    expect(queue.close()).toBe(true);
    expect(queue.tryReceiveAll()).toStrictEqual([42]);
    expect(queue.tryReceiveAll()).toStrictEqual([]);
    expect([queue.closed, queue.size]).toStrictEqual([true, 0]);
  });
});
