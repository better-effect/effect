import { panic, settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel, Receiver, Sender } from '../src/index.ts';
import { channel } from '../src/index.ts';
import { put } from './support/channel.ts';

function thrownNow(thunk: () => unknown): unknown {
  const settled = settleSync(thunk);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

async function takeUpTo(
  queue: Channel<number>,
  minimum: number,
  maximum: number,
): Promise<readonly number[]> {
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

describe('sync/channel close', () => {
  it('[B-Queue-coreconc03-26] close keeps queued items and refuses a new send', async () => {
    const queue = channel<number>(5);
    put(queue, [1, 2, 3]);
    expect(queue.close()).toBe(true);
    expect(queue.close()).toBe(false);
    expect([queue.closed, queue.size]).toStrictEqual([true, 3]);
    await expect(queue.send(6)).resolves.toBe(false);
    expect(queue.trySend(7)).toBe(false);
    expect(queue.size).toBe(3);
    await expect(queue.receive()).resolves.toBe(1);
    await expect(queue.receive()).resolves.toBe(2);
    await expect(queue.receive()).resolves.toBe(3);
    await expect(queue.receive()).resolves.toBeUndefined();
    expect(queue.size).toBe(0);
  });

  it('[B-Queue-coreconc03-32] done waits until the last kept item is taken', async () => {
    const queue = channel<number>(5);
    put(queue, [1, 2, 3]);
    const pending = settledProbe(queue.done);
    expect(queue.close()).toBe(true);
    await flush();
    expect(pending.isDone()).toBe(false);
    expect(queue.tryReceive()).toBe(1);
    expect(queue.tryReceive()).toBe(2);
    await flush();
    expect(pending.isDone()).toBe(false);
    expect(queue.tryReceive()).toBe(3);
    await flush();
    expect(pending.isDone()).toBe(true);
    await expect(queue.done).resolves.toBeUndefined();

    const empty = channel<number>(5);
    expect(empty.close()).toBe(true);
    await flush();
    await expect(empty.done).resolves.toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-11] closed and size move from open to empty', async () => {
    const queue = channel<number>(5);
    expect([queue.closed, queue.size]).toStrictEqual([false, 0]);
    put(queue, [1, 2]);
    expect([queue.closed, queue.size]).toStrictEqual([false, 2]);
    expect(queue.close()).toBe(true);
    expect([queue.closed, queue.size]).toStrictEqual([true, 2]);
    expect(queue.tryReceive()).toBe(1);
    expect([queue.closed, queue.size]).toStrictEqual([true, 1]);
    expect(queue.tryReceive()).toBe(2);
    expect([queue.closed, queue.size]).toStrictEqual([true, 0]);
    await flush();
    await expect(queue.done).resolves.toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-12] a closed remainder ends on a non-waiting read', async () => {
    const one = channel<number>(5);
    expect(one.trySend(42)).toBe(true);
    expect(one.close()).toBe(true);
    expect(one.tryReceive()).toBe(42);
    expect(one.tryReceive()).toBeUndefined();
    expect(one.tryReceiveAll()).toStrictEqual([]);

    const pair = channel<number>(5);
    put(pair, [1, 2]);
    expect(pair.close()).toBe(true);
    expect(pair.tryReceiveAll()).toStrictEqual([1, 2]);
    expect(pair.tryReceiveAll()).toStrictEqual([]);

    const partial = channel<number>(5);
    put(partial, [1, 2]);
    expect(partial.close()).toBe(true);
    expect(await takeUpTo(partial, 5, 5)).toStrictEqual([1, 2]);
    expect(await takeUpTo(partial, 5, 5)).toStrictEqual([]);
    await expect(partial.receive()).resolves.toBeUndefined();
  });

  it('[B-TxQueue-coreconc05-13] a second close stays false and done stays settled', async () => {
    const queue = channel<number>(5);
    expect(queue.close()).toBe(true);
    expect(queue.close()).toBe(false);
    await flush();
    await expect(queue.done).resolves.toBeUndefined();
    expect(queue.close()).toBe(false);
    await expect(queue.done).resolves.toBeUndefined();
    expect(queue.closed).toBe(true);
  });

  it('[B-TxQueue-coreconc05-15] a closed empty queue refuses sends and ends reads', async () => {
    const queue = channel<number>(5);
    expect(queue.close()).toBe(true);
    await expect(queue.send(6)).resolves.toBe(false);
    expect(queue.trySend(7)).toBe(false);
    expect(queue.tryReceive()).toBeUndefined();
    await expect(queue.receive()).resolves.toBeUndefined();
    expect(await takeUpTo(queue, 1, 3)).toStrictEqual([]);
    expect(queue.size).toBe(0);
  });

  it('[B-Queue-coreconc03-25] graceful close delivers the buffer then the waiter', async () => {
    const queue = channel<number>(1);
    expect(queue.trySend(1)).toBe(true);
    const sent = queue.send(2);
    const waiting = settledProbe(sent);
    await flush();
    expect(waiting.isDone()).toBe(false);
    expect(queue.close()).toBe(true);
    expect(queue.size).toBe(1);
    await flush();
    expect(waiting.isDone()).toBe(false);
    await expect(queue.receive()).resolves.toBe(1);
    await expect(sent).resolves.toBe(true);
    expect(queue.size).toBe(1);
    await expect(queue.receive()).resolves.toBe(2);
    await expect(queue.receive()).resolves.toBeUndefined();
    await flush();
    await expect(queue.done).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-37] the single waiting send is kept after close', async () => {
    const queue = channel<number>(0);
    const sent = queue.send(4);
    const waiting = settledProbe(sent);
    await flush();
    expect(waiting.isDone()).toBe(false);
    expect(queue.close()).toBe(true);
    const done = settledProbe(queue.done);
    await flush();
    expect(done.isDone()).toBe(false);
    await expect(queue.send(9)).resolves.toBe(false);
    expect(done.isDone()).toBe(false);
    expect(queue.tryReceive()).toBe(4);
    await expect(sent).resolves.toBe(true);
    await flush();
    expect(done.isDone()).toBe(true);
    await expect(queue.done).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-08] the producer cannot take the item back', async () => {
    const queue = channel<number>(1);
    const reader = queue.receive();
    await flush();
    const sent = queue.send(4);
    const own = queue.receive();
    const ownProbe = settledProbe(own);
    await expect(reader).resolves.toBe(4);
    await expect(sent).resolves.toBe(true);
    await flush();
    expect(ownProbe.isDone()).toBe(false);
    expect(queue.trySend(8)).toBe(true);
    await expect(own).resolves.toBe(8);

    const closing = channel<number>(1);
    const original = closing.receive();
    await flush();
    const produced = closing.send(6);
    const echoed = closing.receive();
    await expect(original).resolves.toBe(6);
    expect(closing.close()).toBe(true);
    await expect(produced).resolves.toBe(true);
    await expect(echoed).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-24] close ends both reads and done in one step', async () => {
    const queue = channel<number>(1);
    const first = queue.receive();
    const second = queue.receive();
    const labels: string[] = [];
    const note = async <T>(pending: Promise<T>, label: string): Promise<T> => {
      const value = await pending;
      labels.push(label);
      return value;
    };
    const watch = Promise.all([
      note(first, 'first'),
      note(second, 'second'),
      note(queue.done, 'done'),
    ]);
    const watching = settledProbe(watch);
    expect(queue.close()).toBe(true);
    await flush();
    expect(watching.isDone()).toBe(true);
    expect(labels).toStrictEqual(['first', 'second', 'done']);
    await expect(watch).resolves.toStrictEqual([undefined, undefined, undefined]);
  });

  it('[B-TxQueue-coreconc05-14] done resolves when close runs in the same step', async () => {
    const queue = channel<number>(3);
    const finished = queue.done;
    const probe = settledProbe(finished);
    expect(queue.close()).toBe(true);
    await flush();
    expect(probe.isDone()).toBe(true);
    await expect(finished).resolves.toBeUndefined();
  });

  it('[B-Queue-coreconc03-03] the waiting receiver gets 41 before done', async () => {
    const queue = channel<number>(1);
    const received = queue.receive();
    const order: unknown[] = [];
    const noteValue = async (): Promise<void> => {
      order.push(await received);
    };
    const noteDone = async (): Promise<void> => {
      await queue.done;
      order.push('done');
    };
    const watch = Promise.all([noteValue(), noteDone()]);
    const sent = queue.send(41);
    expect(queue.close()).toBe(true);
    await expect(sent).resolves.toBe(true);
    await watch;
    expect(order).toStrictEqual([41, 'done']);
  });

  it('[B-Queue-coreconc03-18] iteration keeps identity and early break stays open', async () => {
    const once = channel<object>(1);
    const item = { id: 4 };
    expect(once.trySend(item)).toBe(true);
    expect(once.close()).toBe(true);
    const seen: object[] = [];
    for await (const value of once) seen.push(value);
    expect(seen).toStrictEqual([item]);
    expect(seen[0]).toBe(item);

    const ordered = channel<object>(3);
    const first = { id: 1 };
    const second = { id: 2 };
    const third = { id: 8 };
    expect(ordered.trySend(first)).toBe(true);
    expect(ordered.trySend(second)).toBe(true);
    expect(ordered.trySend(third)).toBe(true);
    expect(ordered.close()).toBe(true);
    const all: object[] = [];
    for await (const value of ordered) all.push(value);
    expect(all).toStrictEqual([first, second, third]);
    expect(all[0]).toBe(first);
    expect(all[1]).toBe(second);
    expect(all[2]).toBe(third);

    const open = channel<number>(3);
    put(open, [4, 8, 6]);
    const taken: number[] = [];
    for await (const value of open) {
      taken.push(value);
      if (taken.length === 1) break;
    }
    expect(taken).toStrictEqual([4]);
    expect(open.closed).toBe(false);
    expect(open.tryReceiveAll()).toStrictEqual([8, 6]);
  });

  it('[B-TxQueue-coreconc05-01] the handle and the receiver share one size', () => {
    const queue = channel<number>(4);
    const writer: Sender<number> = queue;
    const reader: Receiver<number> = queue;
    expect([queue.size, reader.size]).toStrictEqual([0, 0]);
    expect(writer.trySend(42)).toBe(true);
    expect(writer.trySend(1)).toBe(true);
    expect(writer.trySend(2)).toBe(true);
    expect(writer.trySend(3)).toBe(true);
    expect([queue.size, reader.size]).toStrictEqual([4, 4]);
    expect(reader.tryReceive()).toBe(42);
    expect(reader.tryReceiveAll()).toStrictEqual([1, 2, 3]);
    expect([queue.size, reader.size]).toStrictEqual([0, 0]);
  });

  it('[channel:27] two readers split 1 through 6 with nothing repeated', async () => {
    const queue = channel<number>(6);
    put(queue, [1, 2, 3, 4, 5, 6]);
    expect(queue.close()).toBe(true);
    const left: number[] = [];
    const right: number[] = [];
    const read = async (into: number[]): Promise<void> => {
      for await (const value of queue) into.push(value);
    };
    await Promise.all([read(left), read(right)]);
    const combined = [...left, ...right].toSorted((one, other) => one - other);
    expect(combined).toStrictEqual([1, 2, 3, 4, 5, 6]);
  });

  it('[channel:28] an error reason does not reject done or receive', async () => {
    const queue = channel<number>(1);
    const failure = new Error('pipeline stopped');
    const received = queue.receive();
    const probe = settledProbe(received);
    expect(queue.close({ reason: failure })).toBe(true);
    expect(queue.closeReason).toBe(failure);
    await flush();
    expect(probe.isDone()).toBe(true);
    await expect(received).resolves.toBeUndefined();
    await expect(queue.done).resolves.toBeUndefined();
    await expect(queue.receive()).resolves.toBeUndefined();
  });

  it('[channel:29] the entry lists exactly its public values', async () => {
    const entry = await import('../src/index.ts');
    expect(Object.keys(entry).toSorted()).toStrictEqual([
      'CHANNEL_DEFAULTS',
      'DEFAULT_IF_BUSY',
      'DEFAULT_PERMITS',
      'GATE_DEFAULTS',
      'TOPIC_DEFAULTS',
      'channel',
      'gate',
      'semaphore',
      'taskMap',
      'taskSlot',
      'topic',
    ]);
    const queue = entry.channel<number>(1);
    expect(Reflect.has(queue, 'fail')).toBe(false);
    expect(Reflect.has(queue, 'peek')).toBe(false);
  });

  it('[channel:32] a throwing discard leaves the receive waiting', async () => {
    const queue = channel<number>(1);
    const waiting = queue.receive();
    const probe = settledProbe(waiting);
    await flush();
    expect(probe.isDone()).toBe(false);
    const error = new Error('discard failed');
    expect(
      thrownNow(() =>
        queue.close({
          reason: Symbol('R'),
          get discard(): boolean {
            return panic(error);
          },
        }),
      ),
    ).toBe(error);
    expect(queue.closed).toBe(false);
    expect(queue.closeReason).toBeUndefined();
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(queue.close()).toBe(true);
    await expect(waiting).resolves.toBeUndefined();
  });
});
