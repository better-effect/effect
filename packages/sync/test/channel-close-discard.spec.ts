import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel } from '../src/index.ts';
import { channel } from '../src/index.ts';
import { put } from './support/channel.ts';

async function rest(queue: Channel<number>): Promise<readonly number[]> {
  const taken: number[] = [];
  let next = await queue.receive();
  while (next !== undefined) {
    taken.push(next);
    next = await queue.receive();
  }
  return taken;
}

describe('sync/channel close', () => {
  it('[channel:23] the first reason stays, even when it is undefined', () => {
    const plain = channel<number>(1);
    expect(plain.trySend(7)).toBe(true);
    expect(plain.close()).toBe(true);
    expect(plain.closed).toBe(true);
    expect(plain.closeReason).toBeUndefined();
    expect(plain.close({ reason: 'second' })).toBe(false);
    expect(plain.closeReason).toBeUndefined();
    expect(plain.tryReceive()).toBe(7);

    const explicit = channel<number>(1);
    expect(explicit.trySend(8)).toBe(true);
    expect(explicit.close({ reason: undefined })).toBe(true);
    expect(explicit.closed).toBe(true);
    expect(explicit.closeReason).toBeUndefined();
    expect(explicit.close({ reason: 'later' })).toBe(false);
    expect(explicit.closeReason).toBeUndefined();
    expect(explicit.size).toBe(1);

    const reason = Symbol('R');
    const marked = channel<number>(1);
    expect(marked.close({ reason })).toBe(true);
    expect(marked.closed).toBe(true);
    expect(marked.closeReason).toBe(reason);
    expect(marked.close({ reason: Symbol('other') })).toBe(false);
    expect(marked.closeReason).toBe(reason);
  });

  it('[B-Queue-coreconc03-29] discard clears the buffer before the next turn', async () => {
    const queue = channel<number>(2);
    put(queue, [1, 2]);
    const sent = queue.send(3);
    const sentProbe = settledProbe(sent);
    const doneProbe = settledProbe(queue.done);
    await flush();
    expect([sentProbe.isDone(), doneProbe.isDone()]).toStrictEqual([false, false]);
    expect(queue.close({ discard: true })).toBe(true);
    expect(queue.size).toBe(0);
    await flush();
    expect([sentProbe.isDone(), doneProbe.isDone()]).toStrictEqual([true, true]);
    await expect(sent).resolves.toBe(false);
    await expect(queue.done).resolves.toBeUndefined();
    await expect(queue.receive()).resolves.toBeUndefined();

    const empty = channel<number>(2);
    const parked = empty.receive();
    const parkedProbe = settledProbe(parked);
    await flush();
    expect(parkedProbe.isDone()).toBe(false);
    expect(empty.close({ discard: true })).toBe(true);
    await flush();
    expect(parkedProbe.isDone()).toBe(true);
    await expect(parked).resolves.toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-16] discard drops the remainder and later reads end', async () => {
    const many = channel<number>(5);
    put(many, [1, 2, 3]);
    expect(many.close({ discard: true })).toBe(true);
    expect([many.closed, many.size]).toStrictEqual([true, 0]);
    await expect(many.send(9)).resolves.toBe(false);
    expect(many.tryReceive()).toBeUndefined();
    await expect(many.receive()).resolves.toBeUndefined();

    const one = channel<number>(5);
    expect(one.trySend(42)).toBe(true);
    expect(one.close({ discard: true })).toBe(true);
    expect([one.closed, one.size]).toStrictEqual([true, 0]);
    expect(one.tryReceive()).toBeUndefined();
    await expect(one.receive()).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-09] the resumed producer discards the other send', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(0)).toBe(true);
    const resumeAndDiscard = async (): Promise<void> => {
      const accepted = await queue.send(1);
      expect(accepted).toBe(true);
      expect(queue.close({ discard: true })).toBe(true);
    };
    const resumed = resumeAndDiscard();
    const other = queue.send(2);
    const otherProbe = settledProbe(other);
    await flush();
    expect(otherProbe.isDone()).toBe(false);
    expect(queue.tryReceive()).toBe(0);
    await resumed;
    await expect(other).resolves.toBe(false);
    expect([queue.closed, queue.size]).toStrictEqual([true, 0]);
    await expect(queue.receive()).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-30] a close after done has resolved stays false', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(1)).toBe(true);
    const sent = queue.send(2);
    await flush();
    expect(queue.close({ reason: 'first' })).toBe(true);
    expect(queue.close({ reason: 'second', discard: true })).toBe(false);
    await flush();
    await expect(sent).resolves.toBe(false);
    await expect(queue.done).resolves.toBeUndefined();
    expect(queue.close({ discard: true })).toBe(false);
    expect(queue.closeReason).toBe('first');
    expect(queue.size).toBe(0);
  });

  it('[channel:25] a later discard drops items and keeps the first reason', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(1)).toBe(true);
    const sent = queue.send(2);
    await flush();
    expect(queue.close({ reason: 'first' })).toBe(true);
    expect(queue.closeReason).toBe('first');
    expect(queue.size).toBe(1);
    expect(queue.close({ reason: 'second', discard: true })).toBe(false);
    expect(queue.size).toBe(0);
    expect(queue.closeReason).toBe('first');
    await flush();
    await expect(sent).resolves.toBe(false);
    await expect(queue.done).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-06] abort after close rejects the one waiting send', async () => {
    const reason = Symbol('R');
    const queue = channel<number>(1);
    expect(queue.trySend(1)).toBe(true);
    const controller = abortController();
    const sent = early(queue.send(2, { signal: controller.signal }));
    await flush();
    expect(queue.close()).toBe(true);
    controller.abort(reason);
    await expect(sent).rejects.toBe(reason);
    expect(await rest(queue)).toStrictEqual([1]);

    const rendezvous = channel<number>(0);
    const late = abortController();
    const blocked = early(rendezvous.send(4, { signal: late.signal }));
    await flush();
    expect(rendezvous.close()).toBe(true);
    const done = settledProbe(rendezvous.done);
    await flush();
    expect(done.isDone()).toBe(false);
    late.abort(reason);
    await expect(blocked).rejects.toBe(reason);
    await flush();
    expect(done.isDone()).toBe(true);
    await expect(rendezvous.done).resolves.toBeUndefined();
  });
});
