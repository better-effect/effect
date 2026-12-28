import { getEventListeners } from 'node:events';
import { promiseHooks } from 'node:v8';
import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel, ReceiveOptions } from '../src/index.ts';
import { channel } from '../src/index.ts';

function capacityError(value: number): RangeError {
  return new RangeError(`channel: capacity must be a non-negative integer, got ${String(value)}`);
}

function maxError(value: number): RangeError {
  return new RangeError(`channel: max must be a non-negative integer, got ${String(value)}`);
}

function overflowError(value: string): RangeError {
  return new RangeError(`channel: overflow must be wait, drop or slide, got ${value}`);
}

function handOffError(value: string): RangeError {
  return new RangeError(`channel: handOff must be first or newest, got ${value}`);
}

function newestError(): RangeError {
  return new RangeError('channel: handOff newest needs capacity 0 and overflow slide');
}

function minimumError(value: number): RangeError {
  return new RangeError(
    `channel: minimum must be a non-negative integer no greater than max, got ${String(value)}`,
  );
}

const UNDEFINED_ITEM = new TypeError('channel: cannot send undefined; use null');

function callUnknown(target: unknown, thisArg: unknown, args: readonly unknown[]): unknown {
  return typeof target === 'function' ? Reflect.apply(target, thisArg, args) : undefined;
}

async function rejectionOf(value: unknown): Promise<unknown> {
  try {
    await value;
    return undefined;
  } catch (error) {
    return error;
  }
}

interface OpenWait<T> {
  readonly pending: Promise<T>;
  readonly isDone: () => boolean;
}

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

function duringReceive(
  queue: Channel<number>,
  action: () => void,
  options?: ReceiveOptions,
): OpenWait<number | undefined> {
  let made = 0;
  const stop = promiseHooks.onInit(() => {
    made += 1;
    if (made === 2) action();
  });
  const pending = queue.receive(options);
  Reflect.apply(stop, undefined, []);
  const probe = settledProbe(pending);
  return { pending, isDone: () => probe.isDone() };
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
    throw minimumError(minimum);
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

async function refusedUndefined(queue: Channel<number>): Promise<void> {
  const trySend = Reflect.get(queue, 'trySend');
  expect(typeof trySend).toBe('function');
  let thrown: unknown;
  try {
    callUnknown(trySend, queue, [undefined]);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toStrictEqual(UNDEFINED_ITEM);
  const send = Reflect.get(queue, 'send');
  expect(typeof send).toBe('function');
  const pending: unknown = callUnknown(send, queue, [undefined]);
  expect(pending).toBeInstanceOf(Promise);
  expect(await rejectionOf(pending)).toStrictEqual(UNDEFINED_ITEM);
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
    const done = settledProbe(queue.done);
    await flush();
    expect(done.isDone()).toBe(false);
    await expect(queue.send(7)).resolves.toBe(true);
    await expect(queue.send(8)).resolves.toBe(true);
    const third = queue.send(9);
    const waiting = settledProbe(third);
    await flush();
    expect(waiting.isDone()).toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.tryReceive()).toBe(7);
    await expect(third).resolves.toBe(true);
  });

  it('[B-TxQueue-coreconc05-02] a new queue starts empty and open', () => {
    const wide = channel<number>(5);
    const dropping = channel<number>(2, { overflow: 'drop' });
    const sliding = channel<number>(2, { overflow: 'slide' });
    expect([wide.size, wide.closed, wide.capacity]).toStrictEqual([0, false, 5]);
    expect([dropping.size, dropping.closed]).toStrictEqual([0, false]);
    expect([sliding.size, sliding.closed]).toStrictEqual([0, false]);
  });

  it('[channel:2] a bad capacity, mode or hand-off throws before a queue exists', () => {
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => channel<number>(value)).toThrow(capacityError(value));
    }
    const suspend: unknown = { overflow: 'suspend' };
    expect((): unknown => Reflect.apply(channel, undefined, [1, suspend])).toThrow(
      overflowError('suspend'),
    );
    const oldest: unknown = { overflow: 'slide', handOff: 'oldest' };
    expect((): unknown => Reflect.apply(channel, undefined, [0, oldest])).toThrow(
      handOffError('oldest'),
    );
    expect(() => channel<number>(1, { overflow: 'slide', handOff: 'newest' })).toThrow(
      newestError(),
    );
    expect(() => channel<number>(0, { overflow: 'drop', handOff: 'newest' })).toThrow(
      newestError(),
    );
    expect(() => channel<number>(0, { handOff: 'newest' })).toThrow(newestError());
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
      expect(() => queue.tryReceiveAll({ max: value })).toThrow(maxError(value));
      expect(queue.size).toBe(3);
    }
    expect(queue.tryReceiveAll()).toStrictEqual([7, 8, 9]);
  });

  it('[channel:3] each option is read once and a throwing read moves nothing', async () => {
    let overflowReads = 0;
    const dropping = channel<number>(1, {
      get overflow(): 'drop' | 'wait' {
        overflowReads += 1;
        return overflowReads === 1 ? 'drop' : 'wait';
      },
    });
    expect(dropping.trySend(7)).toBe(true);
    expect(dropping.trySend(8)).toBe(false);
    expect(dropping.tryReceive()).toBe(7);
    expect(overflowReads).toBe(1);

    let handOffReads = 0;
    const sliding = channel<number>(0, {
      overflow: 'slide',
      get handOff(): 'first' {
        handOffReads += 1;
        return 'first';
      },
    });
    expect(sliding.trySend(7)).toBe(true);
    expect(sliding.size).toBe(0);
    expect(handOffReads).toBe(1);

    let signalReads = 0;
    const roomy = channel<number>(1);
    const live = abortController();
    await expect(
      roomy.send(7, {
        get signal(): AbortSignal {
          signalReads += 1;
          return live.signal;
        },
      }),
    ).resolves.toBe(true);
    expect(signalReads).toBe(1);
    expect(roomy.tryReceive()).toBe(7);

    let maxReads = 0;
    const queued = channel<number>(2);
    expect(queued.trySend(7)).toBe(true);
    expect(queued.trySend(8)).toBe(true);
    expect(
      queued.tryReceiveAll({
        get max(): number {
          maxReads += 1;
          return 1;
        },
      }),
    ).toStrictEqual([7]);
    expect(queued.tryReceive()).toBe(8);
    expect(maxReads).toBe(1);

    let reasonReads = 0;
    let discardReads = 0;
    const closing = channel<number>(1);
    expect(closing.trySend(7)).toBe(true);
    expect(
      closing.close({
        get reason(): string {
          reasonReads += 1;
          return 'kept';
        },
        get discard(): boolean {
          discardReads += 1;
          return false;
        },
      }),
    ).toBe(true);
    expect([reasonReads, discardReads, closing.closeReason]).toStrictEqual([1, 1, 'kept']);
    expect(closing.tryReceive()).toBe(7);

    const inner = Symbol('inner');
    const outer = Symbol('outer');
    const reentered = channel<number>(1);
    expect(
      reentered.close({
        get reason(): unknown {
          reentered.close({ reason: inner });
          return outer;
        },
      }),
    ).toBe(false);
    expect(reentered.closeReason).toBe(inner);

    const boom = new Error('overflow read');
    let thrown: unknown;
    try {
      channel<number>(1, {
        get overflow(): 'wait' {
          return panic(boom);
        },
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(boom);

    const signalBoom = new Error('signal read');
    const empty = channel<number>(1);
    await expect(
      empty.send(8, {
        get signal(): AbortSignal {
          return panic(signalBoom);
        },
      }),
    ).rejects.toBe(signalBoom);
    expect(empty.tryReceive()).toBeUndefined();
    expect(empty.trySend(7)).toBe(true);
    await expect(
      empty.receive({
        get signal(): AbortSignal {
          return panic(signalBoom);
        },
      }),
    ).rejects.toBe(signalBoom);
    expect(empty.tryReceive()).toBe(7);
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
    for (const value of [1, 2, 3, 4, 5]) {
      await expect(wide.send(value)).resolves.toBe(true);
    }
    expect(wide.size).toBe(5);
    const shorter = channel<number>(10);
    for (const value of [7, 8, 9]) {
      await expect(shorter.send(value)).resolves.toBe(true);
    }
    expect(shorter.size).toBe(3);
  });

  it('[B-TxQueue-coreconc05-17] size is zero before a send and full after two', () => {
    const queue = channel<number>(2);
    expect(queue.size).toBe(0);
    expect(queue.trySend(7)).toBe(true);
    expect(queue.size > 0).toBe(true);
    expect(queue.size >= queue.capacity).toBe(false);
    expect(queue.trySend(8)).toBe(true);
    expect(queue.size >= queue.capacity).toBe(true);
    expect(queue.size).toBe(2);
  });

  it('[B-Cause-coreconc01-07] a full non-waiting send returns false and throws nothing', () => {
    const queue = channel<number>(1);
    expect(queue.trySend(7)).toBe(true);
    let thrown: unknown;
    let accepted = true;
    try {
      accepted = queue.trySend(8);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    expect(accepted).toBe(false);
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
    expect(queue.trySend(4)).toBe(true);
    expect(queue.trySend(5)).toBe(true);
    const first = (async (): Promise<void> => {
      expect(await queue.send(6)).toBe(true);
      expect(await queue.send(7)).toBe(true);
    })();
    const second = queue.send(8);
    await flush();
    expect(queue.tryReceiveAll()).toStrictEqual([4, 5]);
    expect(queue.size).toBe(2);
    await flush();
    expect(queue.size).toBe(2);
    expect(queue.tryReceiveAll()).toStrictEqual([6, 8]);
    expect(queue.size).toBe(1);
    expect(queue.tryReceive()).toBe(7);
    expect(queue.size).toBe(0);
    await first;
    await expect(second).resolves.toBe(true);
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

    const head = channel<number>(0);
    const leading = head.send(7);
    const trailing = head.send(8);
    const taken = (async (): Promise<readonly number[]> => {
      const value = await head.receive();
      return value === undefined ? [] : [value, ...head.tryReceiveAll()];
    })();
    await expect(taken).resolves.toStrictEqual([7]);
    await expect(leading).resolves.toBe(true);
    const trailingProbe = settledProbe(trailing);
    await flush();
    expect(trailingProbe.isDone()).toBe(false);
    await expect(head.receive()).resolves.toBe(8);
  });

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
      expect(() => queue.tryReceiveAll({ max: value })).toThrow(maxError(value));
      expect(queue.size).toBe(3);
    }
    expect(() => {
      void takeBetween(queue, -1, 2);
    }).toThrow(minimumError(-1));
    expect(() => {
      void takeBetween(queue, 3, 1);
    }).toThrow(minimumError(3));
    expect(queue.tryReceiveAll()).toStrictEqual([7, 8, 9]);

    const open = channel<number>(3);
    expect(open.trySend(7)).toBe(true);
    expect(open.trySend(8)).toBe(true);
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
    expect([queue.trySend(1), queue.trySend(2), queue.trySend(3), queue.trySend(4)]).toStrictEqual([
      true,
      true,
      true,
      true,
    ]);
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
    const ignored = queue.receive({ signal: AbortSignal.abort(reason) });
    const first = queue.receive();
    const second = queue.receive();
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

  it('[B-Queue-coreconc03-21] abort skips a reader and the committed item stays', async () => {
    const reason = Symbol('R');
    const before = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const skipped = before.receive({ signal: AbortSignal.abort(reason) });
    const target = before.receive();
    expect(before.trySend(6)).toBe(true);
    await expect(skipped).rejects.toBe(reason);
    await expect(target).resolves.toBe(6);

    const committed = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const controller = abortController();
    const held = committed.receive({ signal: controller.signal });
    expect(committed.trySend(6)).toBe(true);
    controller.abort(reason);
    await expect(held).resolves.toBe(6);
    expect(committed.tryReceive()).toBeUndefined();

    const closed = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const kept = closed.receive();
    expect(closed.trySend(8)).toBe(true);
    expect(closed.close()).toBe(true);
    await expect(kept).resolves.toBe(8);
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
    const queue = channel<object | null>(1);
    const item = { id: 7 };
    await expect(queue.send(item)).resolves.toBe(true);
    const next = queue.send(null);
    const received: unknown = await queue.receive();
    expect(received).toBe(item);
    await expect(next).resolves.toBe(true);
    expect(await queue.receive()).toBeNull();
    expect(queue.closed).toBe(false);
  });

  it('[channel:14] an untyped undefined send is a TypeError and moves nothing', async () => {
    const room = channel<number>(1);
    await refusedUndefined(room);
    expect(room.size).toBe(0);
    expect(room.trySend(1)).toBe(true);
    expect(room.tryReceive()).toBe(1);

    const queuedSender = channel<number>(1);
    expect(queuedSender.trySend(4)).toBe(true);
    const waiting = queuedSender.send(5);
    await refusedUndefined(queuedSender);
    expect(queuedSender.size).toBe(1);
    const still = settledProbe(waiting);
    await flush();
    expect(still.isDone()).toBe(false);
    expect(queuedSender.tryReceive()).toBe(4);
    await expect(waiting).resolves.toBe(true);

    const queuedReceiver = channel<number>(1);
    const reader = queuedReceiver.receive();
    const readerProbe = settledProbe(reader);
    await refusedUndefined(queuedReceiver);
    await flush();
    expect(readerProbe.isDone()).toBe(false);
    expect(queuedReceiver.trySend(1)).toBe(true);
    await expect(reader).resolves.toBe(1);
  });

  it('[channel:16] an already aborted signal rejects before any item moves', async () => {
    const reason = Symbol('R');
    const signal = AbortSignal.abort(reason);
    const empty = channel<number>(1);
    await expect(empty.send(7, { signal })).rejects.toBe(reason);
    expect(empty.tryReceiveAll()).toStrictEqual([]);
    const filled = channel<number>(1);
    expect(filled.trySend(8)).toBe(true);
    await expect(filled.receive({ signal })).rejects.toBe(reason);
    expect(filled.tryReceive()).toBe(8);
  });

  it('[B-Queue-coreconc03-22] aborting a waiting send never delivers that item', async () => {
    const queue = channel<number>(2);
    expect(queue.trySend(1)).toBe(true);
    expect(queue.trySend(2)).toBe(true);
    const controller = abortController();
    const reason = Symbol('R');
    const waiting = queue.send(3, { signal: controller.signal });
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(queue.tryReceiveAll()).toStrictEqual([1, 2]);
    await expect(queue.send(5)).resolves.toBe(true);
    expect(queue.tryReceiveAll()).toStrictEqual([5]);
  });

  it('[B-Queue-coreconc03-23] aborting a read loses no item', async () => {
    const reason = Symbol('R');
    const queue = channel<number>(1);
    const controller = abortController();
    const first = queue.receive({ signal: controller.signal });
    const second = queue.receive();
    controller.abort(reason);
    expect(queue.trySend(1)).toBe(true);
    await expect(first).rejects.toBe(reason);
    await expect(second).resolves.toBe(1);

    const buffered = channel<number>(1);
    const alone = abortController();
    const dropped = buffered.receive({ signal: alone.signal });
    alone.abort(reason);
    await expect(dropped).rejects.toBe(reason);
    expect(buffered.trySend(2)).toBe(true);
    expect(buffered.tryReceive()).toBe(2);

    const direct = channel<number>(1);
    expect(direct.trySend(6)).toBe(true);
    const taken = direct.tryReceive();
    expect(taken).toBe(6);
    expect(direct.tryReceiveAll()).toStrictEqual([]);

    const rendezvous = channel<number>(0);
    const meet = abortController();
    const pending = rendezvous.receive({ signal: meet.signal });
    meet.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(rendezvous.trySend(6)).toBe(false);
    expect(rendezvous.size).toBe(0);
  });

  it('[channel:19] a settled wait ignores a later abort and a synthetic event', async () => {
    const received = abortController();
    const queue = channel<number>(1);
    const pending = queue.receive({ signal: received.signal });
    expect(getEventListeners(received.signal, 'abort').length).toBe(1);
    expect(queue.trySend(7)).toBe(true);
    await expect(pending).resolves.toBe(7);
    expect(getEventListeners(received.signal, 'abort').length).toBe(0);
    received.abort(Symbol('later'));
    expect(queue.size).toBe(0);

    const sent = abortController();
    const writer = channel<number>(1);
    await expect(writer.send(8, { signal: sent.signal })).resolves.toBe(true);
    sent.abort(Symbol('later'));
    expect(writer.tryReceive()).toBe(8);

    const synthetic = abortController();
    const live = channel<number>(1);
    const waiting = live.receive({ signal: synthetic.signal });
    const probe = settledProbe(waiting);
    expect(getEventListeners(synthetic.signal, 'abort').length).toBe(1);
    synthetic.signal.dispatchEvent(new Event('abort'));
    await flush();
    expect(probe.isDone()).toBe(false);
    const reason = Symbol('R');
    synthetic.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(getEventListeners(synthetic.signal, 'abort').length).toBe(0);
    expect(live.trySend(9)).toBe(true);
    expect(live.tryReceive()).toBe(9);

    const raced = channel<number>(1);
    const admitted = duringReceive(raced, () => {
      expect(raced.trySend(6)).toBe(true);
    });
    await flush();
    expect(admitted.isDone()).toBe(true);
    await expect(admitted.pending).resolves.toBe(6);

    const closed = channel<number>(1);
    const ended = duringReceive(closed, () => {
      expect(closed.close()).toBe(true);
    });
    await flush();
    expect(ended.isDone()).toBe(true);
    await expect(ended.pending).resolves.toBeUndefined();

    const installing = abortController();
    const installReason = Symbol('install');
    const original = installing.signal.addEventListener.bind(installing.signal);
    Reflect.set(
      installing.signal,
      'addEventListener',
      (...args: Parameters<AbortSignal['addEventListener']>) => {
        Reflect.apply(original, installing.signal, args);
        if (args[0] === 'abort') installing.abort(installReason);
      },
    );
    const strand = channel<number>(1);
    await expect(strand.receive({ signal: installing.signal })).rejects.toBe(installReason);
    expect(strand.trySend(4)).toBe(true);
    expect(strand.tryReceive()).toBe(4);
  });
});
