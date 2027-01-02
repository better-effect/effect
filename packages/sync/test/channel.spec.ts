import { promiseHooks } from 'node:v8';
import { settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel } from '../src/index.ts';
import { channel } from '../src/index.ts';
import { duringReceive, expectRangeError } from './support/channel.ts';
import type { OpenWait } from './support/channel.ts';

function duringSend(queue: Channel<number>, value: number, action: () => void): OpenWait<boolean> {
  let made = 0;
  const stop = promiseHooks.onInit(() => {
    made += 1;
    if (made === 2) action();
  });
  const pending = queue.send(value);
  Reflect.apply(stop, undefined, []);
  const probe = settledProbe(pending);
  return { pending, isDone: () => probe.isDone() };
}

describe('sync/channel', () => {
  it('[channel:1] a queue of two accepts two sends and the third waits', async () => {
    const queue = channel<number>(2);
    const entry = await import('../src/index.ts');
    const defaults: unknown = Reflect.get(entry, 'CHANNEL_DEFAULTS');
    expect(Object.isFrozen(defaults)).toBe(true);
    expect(defaults).toStrictEqual({ overflow: 'wait', discard: false, handOff: 'first' });
    expect([queue.capacity, queue.size, queue.closed, queue.closeReason]).toStrictEqual([
      2,
      0,
      false,
      undefined,
    ]);
    const finished = queue.done;
    expect(queue.done).toBe(finished);
    const done = settledProbe(finished);
    await flush();
    expect(done.isDone()).toBe(false);
    await expect(queue.send(7)).resolves.toBe(true);
    expect(queue.done).toBe(finished);
    await expect(queue.send(8)).resolves.toBe(true);
    const third = queue.send(9);
    const waiting = settledProbe(third);
    await flush();
    expect(waiting.isDone()).toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.done).toBe(finished);
    expect(queue.tryReceive()).toBe(7);
    await expect(third).resolves.toBe(true);
  });

  it('[B-TxQueue-coreconc05-02] a new queue starts empty and open', () => {
    const wide = channel<number>(5);
    const dropping = channel<number>(2, { overflow: 'drop' });
    const sliding = channel<number>(2, { overflow: 'slide' });
    expect([wide.size, wide.closed, wide.capacity]).toStrictEqual([0, false, 5]);
    expect([dropping.size, dropping.closed, dropping.capacity]).toStrictEqual([0, false, 2]);
    expect([sliding.size, sliding.closed, sliding.capacity]).toStrictEqual([0, false, 2]);
  });

  it('[channel:2] a bad capacity, mode or hand-off throws before a queue exists', () => {
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expectRangeError(() => channel<number>(value), 'capacity');
    }
    const suspend: unknown = { overflow: 'suspend' };
    expectRangeError(() => {
      Reflect.apply(channel, undefined, [1, suspend]);
    }, 'overflow');
    const oldest: unknown = { overflow: 'slide', handOff: 'oldest' };
    expectRangeError(() => {
      Reflect.apply(channel, undefined, [0, oldest]);
    }, 'handOff');
    expectRangeError(() => channel<number>(1, { overflow: 'slide', handOff: 'newest' }), 'handOff');
    expectRangeError(() => channel<number>(0, { overflow: 'drop', handOff: 'newest' }), 'handOff');
    expectRangeError(() => channel<number>(0, { handOff: 'newest' }), 'handOff');
    const rendezvous = channel<number>(0);
    const dropping = channel<number>(1, { overflow: 'drop' });
    const newest = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    expect(rendezvous.tryReceive()).toBeUndefined();
    expect(dropping.trySend(7)).toBe(true);
    expect(dropping.tryReceive()).toBe(7);
    expect(newest.tryReceive()).toBeUndefined();
  });

  it('[B-Queue-coreconc03-17] a bad batch count takes nothing', () => {
    const queue = channel<number>(3);
    expect(queue.trySend(7)).toBe(true);
    expect(queue.trySend(8)).toBe(true);
    expect(queue.trySend(9)).toBe(true);
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expectRangeError(() => queue.tryReceiveAll({ max: value }), 'max');
      expect(queue.size).toBe(3);
    }
    expect(queue.tryReceiveAll()).toStrictEqual([7, 8, 9]);
  });

  it('[B-Queue-coreconc03-27] a non-waiting read returns undefined when empty', async () => {
    const queue = channel<number>(2);
    expect(queue.tryReceive()).toBeUndefined();
    await expect(queue.send(42)).resolves.toBe(true);
    expect(queue.tryReceive()).toBe(42);
    expect(queue.tryReceive()).toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-04] a text item and one number each arrive once', async () => {
    const words = channel<string>(1);
    await expect(words.send('hello')).resolves.toBe(true);
    await expect(words.receive()).resolves.toBe('hello');
    const numbers = channel<number>(1);
    await expect(numbers.send(42)).resolves.toBe(true);
    expect(numbers.tryReceive()).toBe(42);
    expect(numbers.tryReceive()).toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-05] five sends into a wide queue leave five items', async () => {
    const wide = channel<number>(10);
    const sizes: number[] = [];
    for (const value of [1, 2, 3, 4, 5]) {
      await expect(wide.send(value)).resolves.toBe(true);
      sizes.push(wide.size);
    }
    expect(sizes).toStrictEqual([1, 2, 3, 4, 5]);
  });

  it('[B-TxQueue-coreconc05-17] size is zero before a send and full after two', async () => {
    const queue = channel<number>(2);
    expect(queue.size).toBe(0);
    await expect(queue.send(1)).resolves.toBe(true);
    expect(queue.size).toBe(1);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.size).toBe(2);
    expect(queue.trySend(3)).toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.tryReceive()).toBe(1);
    expect(queue.tryReceive()).toBe(2);
    expect(queue.tryReceive()).toBeUndefined();
  });

  it('[B-Cause-coreconc01-07] a full non-waiting send returns false and throws nothing', () => {
    const queue = channel<number>(1);
    expect(queue.trySend(7)).toBe(true);
    expect(settleSync(() => queue.trySend(8))).toStrictEqual({ kind: 'ok', value: false });
    expect(queue.tryReceiveAll()).toStrictEqual([7]);
  });

  it('[B-Queue-coreconc03-05] a producer of four items resumes after each pair', async () => {
    const queue = channel<number>(2);
    const accepted: boolean[] = [];
    const loop = (async (): Promise<void> => {
      for (const value of [1, 2, 3, 4]) accepted.push(await queue.send(value));
    })();
    const probe = settledProbe(loop);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(queue.tryReceiveAll()).toStrictEqual([1, 2]);
    await flush();
    expect(queue.tryReceiveAll()).toStrictEqual([3, 4]);
    await loop;
    expect(accepted).toStrictEqual([true, true, true, true]);
  });

  it('[B-Queue-coreconc03-07] the resumed sender keeps its item and can read it', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(4)).toBe(true);
    const producer = (async (): Promise<number | undefined> => {
      expect(await queue.send(6)).toBe(true);
      return queue.receive();
    })();
    expect(queue.tryReceive()).toBe(4);
    await expect(producer).resolves.toBe(6);
    expect(queue.tryReceiveAll()).toStrictEqual([]);
  });

  it('[B-Queue-coreconc03-10] admitting waiting senders never fills past capacity', async () => {
    const queue = channel<number>(2);
    expect(queue.trySend(0)).toBe(true);
    expect(queue.trySend(1)).toBe(true);
    const two = queue.send(2);
    const producer = (async (): Promise<void> => {
      expect(await two).toBe(true);
      expect(await queue.send(3)).toBe(true);
    })();
    const four = queue.send(4);
    const twoProbe = settledProbe(two);
    const fourProbe = settledProbe(four);
    await flush();
    expect([twoProbe.isDone(), fourProbe.isDone()]).toStrictEqual([false, false]);
    expect(queue.size).toBe(2);
    expect(queue.tryReceiveAll()).toStrictEqual([0, 1]);
    expect(queue.size).toBe(2);
    await flush();
    expect(queue.size).toBe(2);
    expect(queue.tryReceiveAll()).toStrictEqual([2, 4]);
    expect(queue.size).toBe(1);
    expect(queue.tryReceive()).toBe(3);
    expect(queue.size).toBe(0);
    await producer;
    await expect(four).resolves.toBe(true);
  });

  it('[B-Queue-coreconc03-01] a take during send registration admits that send once', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(7)).toBe(true);
    const sent = duringSend(queue, 8, () => {
      expect(queue.tryReceive()).toBe(7);
    });
    await flush();
    expect(sent.isDone()).toBe(true);
    await expect(sent.pending).resolves.toBe(true);
    expect(queue.tryReceive()).toBe(8);
    expect(queue.tryReceive()).toBeUndefined();
  });

  it('[B-Queue-coreconc03-34] a non-waiting send wakes each waiting reader in order', async () => {
    const queue = channel<number>(1);
    const first = queue.receive();
    const second = queue.receive();
    const done = settledProbe(queue.done);
    expect(queue.trySend(7)).toBe(true);
    expect(queue.trySend(8)).toBe(true);
    await expect(first).resolves.toBe(7);
    await expect(second).resolves.toBe(8);
    await flush();
    expect(done.isDone()).toBe(false);
    expect(queue.trySend(9)).toBe(true);
    await expect(queue.receive()).resolves.toBe(9);
  });

  it('[B-Queue-coreconc03-12] a waiting reader completes when another task sends', async () => {
    const queue = channel<number>(1);
    const direct = duringReceive(queue, () => {
      expect(queue.trySend(7)).toBe(true);
    });
    await flush();
    expect(direct.isDone()).toBe(true);
    await expect(direct.pending).resolves.toBe(7);
    expect(queue.size).toBe(0);

    const batched = channel<number>(1);
    const batch = (async (): Promise<readonly number[]> => {
      const head = await batched.receive();
      return head === undefined ? [] : [head, ...batched.tryReceiveAll()];
    })();
    const waiting = settledProbe(batch);
    await flush();
    expect(waiting.isDone()).toBe(false);
    expect(batched.trySend(8)).toBe(true);
    await expect(batch).resolves.toStrictEqual([8]);
    expect(batched.size).toBe(0);
  });

  it('[B-Queue-coreconc03-02] at capacity zero the two sides meet in either order', async () => {
    const senderFirst = channel<number>(0);
    const sent = senderFirst.send(7);
    const sentProbe = settledProbe(sent);
    await flush();
    expect(sentProbe.isDone()).toBe(false);
    expect(senderFirst.size).toBe(0);
    await expect(senderFirst.receive()).resolves.toBe(7);
    await expect(sent).resolves.toBe(true);

    const readerFirst = channel<number>(0);
    const received = readerFirst.receive();
    const receivedProbe = settledProbe(received);
    await flush();
    expect(receivedProbe.isDone()).toBe(false);
    await expect(readerFirst.send(8)).resolves.toBe(true);
    await expect(received).resolves.toBe(8);
    expect(readerFirst.size).toBe(0);

    const dropping = channel<number>(0, { overflow: 'drop' });
    await expect(dropping.send(7)).resolves.toBe(false);
    expect(dropping.trySend(8)).toBe(false);
    const waiting = channel<number>(0);
    expect(waiting.trySend(7)).toBe(false);
    const reader = waiting.receive();
    expect(waiting.trySend(8)).toBe(true);
    await expect(reader).resolves.toBe(8);
  });

  it('[B-Queue-coreconc03-35] the next send waits, and a drain takes only the head', async () => {
    const queue = channel<number>(0);
    const first = queue.send(7);
    await expect(queue.receive()).resolves.toBe(7);
    await expect(first).resolves.toBe(true);
    const second = queue.send(8);
    const secondProbe = settledProbe(second);
    await flush();
    expect(secondProbe.isDone()).toBe(false);
    await expect(queue.receive()).resolves.toBe(8);
    await expect(second).resolves.toBe(true);

    const head = channel<number>(0);
    const order: string[] = [];
    const taken = (async (): Promise<readonly number[]> => {
      const value = await head.receive();
      const batch = value === undefined ? [] : [value, ...head.tryReceiveAll()];
      order.push('batch');
      return batch;
    })();
    const producer = (async (): Promise<void> => {
      expect(await head.send(7)).toBe(true);
      order.push('resumed');
      expect(await head.send(8)).toBe(true);
    })();
    await expect(taken).resolves.toStrictEqual([7]);
    const producing = settledProbe(producer);
    await flush();
    expect(producing.isDone()).toBe(false);
    await expect(head.receive()).resolves.toBe(8);
    await producer;
    expect(order).toStrictEqual(['batch', 'resumed']);
  });
});
