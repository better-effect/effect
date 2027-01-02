import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { channel } from '../src/index.ts';

describe('sync/channel part 2', () => {
  it('[B-Queue-coreconc03-19] a full dropping queue refuses the later items', async () => {
    const queue = channel<number>(2, { overflow: 'drop' });
    expect([queue.trySend(1), queue.trySend(2), queue.trySend(3), queue.trySend(4)]).toStrictEqual([
      true,
      true,
      false,
      false,
    ]);
    await expect(queue.send(5)).resolves.toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.tryReceiveAll()).toStrictEqual([1, 2]);
  });

  it('[B-Queue-coreconc03-20] a full sliding queue keeps the newest items', async () => {
    const queue = channel<number>(2, { overflow: 'slide' });
    const sizes: number[] = [];
    for (const value of [1, 2, 3, 4]) {
      expect(queue.trySend(value)).toBe(true);
      sizes.push(queue.size);
    }
    expect(sizes).toStrictEqual([1, 2, 2, 2]);
    await expect(queue.send(5)).resolves.toBe(true);
    expect(queue.size).toBe(2);
    expect(queue.tryReceiveAll()).toStrictEqual([4, 5]);
  });

  it('[B-TxQueue-coreconc05-19] only slide accepts a third send into a queue of two', async () => {
    const dropping = channel<number>(2, { overflow: 'drop' });
    await expect(dropping.send(1)).resolves.toBe(true);
    await expect(dropping.send(2)).resolves.toBe(true);
    await expect(dropping.send(3)).resolves.toBe(false);
    expect(dropping.size).toBe(2);
    const sliding = channel<number>(2, { overflow: 'slide' });
    await expect(sliding.send(1)).resolves.toBe(true);
    await expect(sliding.send(2)).resolves.toBe(true);
    await expect(sliding.send(3)).resolves.toBe(true);
    expect(sliding.size).toBe(2);
    expect(sliding.tryReceive()).toBe(2);
  });

  it('[channel:11] the first hand-off commits inside the send', async () => {
    const queue = channel<number>(0, { overflow: 'slide' });
    expect(queue.trySend(0)).toBe(true);
    expect(queue.size).toBe(0);
    const reason = Symbol('R');
    const controller = abortController();
    const ignored = queue.receive({ signal: controller.signal });
    const first = queue.receive();
    const second = queue.receive();
    controller.abort(reason);
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.trySend(3)).toBe(true);
    await expect(ignored).rejects.toBe(reason);
    await expect(first).resolves.toBe(1);
    await expect(second).resolves.toBe(2);
    expect(queue.size).toBe(0);
    expect(queue.tryReceive()).toBeUndefined();
  });

  it('[channel:12] newest replaces the waiting reader until that reader resumes', async () => {
    const queue = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const first = queue.receive();
    const second = queue.receive();
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    expect(queue.trySend(3)).toBe(true);
    expect(queue.size).toBe(0);
    const secondProbe = settledProbe(second);
    await expect(first).resolves.toBe(3);
    await flush();
    expect(secondProbe.isDone()).toBe(false);
    expect(queue.trySend(4)).toBe(true);
    await expect(second).resolves.toBe(4);

    const discarded = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    expect(discarded.trySend(9)).toBe(true);
    expect(discarded.size).toBe(0);
    expect(discarded.tryReceive()).toBeUndefined();
  });

  it('[channel:33] [regression] a discarding close keeps the item with its receiver', async () => {
    const queue = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const kept = queue.receive();
    expect(queue.trySend(1)).toBe(true);
    expect(queue.close({ discard: true })).toBe(true);
    await expect(kept).resolves.toBe(1);
    await expect(queue.done).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-04] later edits to the source array do not change the sent items', () => {
    const queue = channel<number>(3);
    const source = [1, 2, 3];
    for (const value of source) expect(queue.trySend(value)).toBe(true);
    source[0] = 9;
    source.push(4);
    expect(queue.tryReceiveAll()).toStrictEqual([1, 2, 3]);
  });

  it('[channel:13] an object and null each arrive unchanged while the queue is open', async () => {
    const queue = channel<object | null>(2);
    const item = { id: 7 };
    await expect(queue.send(item)).resolves.toBe(true);
    await expect(queue.send(null)).resolves.toBe(true);
    expect(queue.size).toBe(2);
    const received: unknown = await queue.receive();
    expect(received).toBe(item);
    expect(await queue.receive()).toBeNull();
    expect(queue.closed).toBe(false);

    const narrow = channel<object | null>(1);
    await expect(narrow.send(item)).resolves.toBe(true);
    const next = narrow.send(null);
    const first: unknown = await narrow.receive();
    expect(first).toBe(item);
    await expect(next).resolves.toBe(true);
    expect(await narrow.receive()).toBeNull();
    expect(narrow.closed).toBe(false);
  });
});
