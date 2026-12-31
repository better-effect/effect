import { getEventListeners } from 'node:events';
import { promiseHooks } from 'node:v8';
import { causeOf, op, panic, run, settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type {
  Channel,
  ChannelOptions,
  CloseOptions,
  ReceiveOptions,
  SendOptions,
  TryReceiveAllOptions,
} from '../src/index.ts';
import { channel } from '../src/index.ts';

function expectRangeError(thunk: () => unknown, argument: string): void {
  expect(thunk).toThrow(RangeError);
  expect(thunk).toThrow(argument);
}

function minimumError(value: number): RangeError {
  return new RangeError(
    `channel: minimum must be a non-negative integer no greater than max, got ${String(value)}`,
  );
}

function thrownNow(thunk: () => unknown): unknown {
  const settled = settleSync(thunk);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function onInstall(signal: AbortSignal, action: () => void): void {
  const original = signal.addEventListener.bind(signal);
  Reflect.set(
    signal,
    'addEventListener',
    (...args: Parameters<AbortSignal['addEventListener']>) => {
      Reflect.apply(original, signal, args);
      action();
    },
  );
}

function failInstall(signal: AbortSignal, error: Error): void {
  Reflect.set(signal, 'addEventListener', () => panic(error));
}

function failingField<T extends object>(
  empty: T,
  field: keyof T & string,
  error: Error,
): { readonly options: T; readonly reads: () => number } {
  let reads = 0;
  const options = new Proxy<T>(empty, {
    get: (_target, key): undefined => {
      if (key !== field) return undefined;
      reads += 1;
      return panic(error);
    },
  });
  return { options, reads: () => reads };
}

type Consume = (queue: Channel<number>, signal: AbortSignal, into: number[]) => Promise<void>;

const takeDirect: Consume = async (queue, signal, into) => {
  const value = await queue.receive({ signal });
  if (value !== undefined) into.push(value);
};

const waitThenDrain: Consume = async (queue, signal, into) => {
  const value = await queue.receive({ signal });
  if (value !== undefined) into.push(value, ...queue.tryReceiveAll());
};

const batchOfTwo: Consume = async (queue, signal, into) => {
  while (into.length < 2) {
    const value = await queue.receive({ signal });
    if (value === undefined) return;
    into.push(value);
  }
};

async function cancelAndDeliver(
  consume: Consume,
  order: 'abort first' | 'delivery first',
  reason: symbol,
): Promise<{ readonly ended: unknown; readonly all: readonly number[] }> {
  const queue = channel<number>(0);
  const controller = abortController();
  const into: number[] = [];
  const consumed = run(op('consume')(async () => consume(queue, controller.signal, into)));
  if (order === 'abort first') controller.abort(reason);
  const sent = queue.send(1);
  if (order === 'delivery first') controller.abort(reason);
  const outcome = await consumed;
  const ended: unknown = outcome.kind === 'ok' ? 'returned' : causeOf(outcome);
  const rest = queue.tryReceiveAll();
  await expect(sent).resolves.toBe(true);
  return { ended, all: [...into, ...rest] };
}

function callUnknown(target: unknown, thisArg: unknown, args: readonly unknown[]): unknown {
  return typeof target === 'function' ? Reflect.apply(target, thisArg, args) : undefined;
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

async function refusedUndefined(queue: Channel<number>): Promise<void> {
  const trySend = Reflect.get(queue, 'trySend');
  expect(typeof trySend).toBe('function');
  const refuse = (): unknown => callUnknown(trySend, queue, [undefined]);
  expect(refuse).toThrow(TypeError);
  expect(refuse).toThrow('undefined');
  expect(refuse).toThrow('null');
  const send = Reflect.get(queue, 'send');
  expect(typeof send).toBe('function');
  const pending = callUnknown(send, queue, [undefined]);
  expect(pending).toBeInstanceOf(Promise);
  const rejected = await rejectionOf(Promise.resolve(pending));
  expect(rejected).toBeInstanceOf(TypeError);
  expect(String(rejected)).toContain('undefined');
  expect(String(rejected)).toContain('null');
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
          return maxReads === 1 ? 1 : 2;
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
          return reasonReads === 1 ? 'kept' : 'changed';
        },
        get discard(): boolean {
          discardReads += 1;
          return discardReads > 1;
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
    expect(
      thrownNow(() =>
        channel<number>(1, {
          get overflow(): 'wait' {
            return panic(boom);
          },
        }),
      ),
    ).toBe(boom);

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

    let receiveReads = 0;
    const fed = channel<number>(1);
    expect(fed.trySend(7)).toBe(true);
    await expect(
      fed.receive({
        get signal(): AbortSignal {
          receiveReads += 1;
          return live.signal;
        },
      }),
    ).resolves.toBe(7);
    expect(receiveReads).toBe(1);

    const modeBag: { overflow: 'drop' | 'wait' } = { overflow: 'drop' };
    const modes = channel<number>(1, modeBag);
    modeBag.overflow = 'wait';
    expect(modes.trySend(1)).toBe(true);
    const refused = modes.send(2);
    const refusedProbe = settledProbe(refused);
    await flush();
    expect(refusedProbe.isDone()).toBe(true);
    await expect(refused).resolves.toBe(false);

    const handBag: { overflow: 'slide'; handOff: 'first' | 'newest' } = {
      overflow: 'slide',
      handOff: 'newest',
    };
    const newest = channel<number>(0, handBag);
    handBag.handOff = 'first';
    const replaced = newest.receive();
    const later = newest.receive();
    expect(newest.trySend(1)).toBe(true);
    expect(newest.trySend(2)).toBe(true);
    await expect(replaced).resolves.toBe(2);
    expect(newest.close()).toBe(true);
    await expect(later).resolves.toBeUndefined();

    const sendKept = abortController();
    const sendSwapped = abortController();
    let sendSignal = sendKept.signal;
    let sendReads = 0;
    const sending = channel<number>(0).send(7, {
      get signal(): AbortSignal {
        sendReads += 1;
        return sendSignal;
      },
    });
    const sendingProbe = settledProbe(sending);
    expect(sendReads).toBe(1);
    await flush();
    expect(sendingProbe.isDone()).toBe(false);
    sendSignal = sendSwapped.signal;
    sendSwapped.abort(Symbol('swapped'));
    const sendReason = Symbol('send');
    sendKept.abort(sendReason);
    await expect(sending).rejects.toBe(sendReason);
    expect(sendReads).toBe(1);

    const readKept = abortController();
    const readSwapped = abortController();
    let readSignal = readKept.signal;
    let readReads = 0;
    const reading = channel<number>(0).receive({
      get signal(): AbortSignal {
        readReads += 1;
        return readSignal;
      },
    });
    const readingProbe = settledProbe(reading);
    expect(readReads).toBe(1);
    await flush();
    expect(readingProbe.isDone()).toBe(false);
    readSignal = readSwapped.signal;
    readSwapped.abort(Symbol('swapped'));
    const readReason = Symbol('read');
    readKept.abort(readReason);
    await expect(reading).rejects.toBe(readReason);
    expect(readReads).toBe(1);

    const same = new Error('option read');
    expect(
      thrownNow(() =>
        channel<number>(0, {
          overflow: 'slide',
          get handOff(): 'first' {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    const retried = channel<number>(2);
    expect(retried.trySend(7)).toBe(true);
    expect(retried.trySend(8)).toBe(true);
    expect(
      thrownNow(() =>
        retried.tryReceiveAll({
          get max(): number {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    expect(retried.size).toBe(2);
    expect(
      thrownNow(() =>
        retried.close({
          get reason(): string {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    expect([retried.closed, retried.closeReason]).toStrictEqual([false, undefined]);
    expect(retried.tryReceiveAll()).toStrictEqual([7, 8]);
    expect(retried.close({ reason: 'retry' })).toBe(true);
    expect(retried.closeReason).toBe('retry');

    const grown = channel<number>(3);
    expect(grown.trySend(1)).toBe(true);
    expect(grown.trySend(2)).toBe(true);
    expect(
      grown.tryReceiveAll({
        get max(): number {
          grown.trySend(3);
          return 10;
        },
      }),
    ).toStrictEqual([1, 2, 3]);
    expect(grown.size).toBe(0);

    const trapped = new Error('proxy read');
    const overflow = failingField<ChannelOptions>({}, 'overflow', trapped);
    expect(thrownNow(() => channel<number>(1, overflow.options))).toBe(trapped);
    expect(overflow.reads()).toBe(1);
    const handOff = failingField<ChannelOptions>({}, 'handOff', trapped);
    expect(thrownNow(() => channel<number>(0, handOff.options))).toBe(trapped);
    expect(handOff.reads()).toBe(1);

    const held = channel<number>(1);
    const sendTrap = failingField<SendOptions>({}, 'signal', trapped);
    await expect(held.send(8, sendTrap.options)).rejects.toBe(trapped);
    expect(sendTrap.reads()).toBe(1);
    expect(held.size).toBe(0);
    expect(held.trySend(7)).toBe(true);
    const receiveTrap = failingField<ReceiveOptions>({}, 'signal', trapped);
    await expect(held.receive(receiveTrap.options)).rejects.toBe(trapped);
    expect(receiveTrap.reads()).toBe(1);
    expect(held.size).toBe(1);

    const max = failingField<TryReceiveAllOptions>({}, 'max', trapped);
    expect(thrownNow(() => held.tryReceiveAll(max.options))).toBe(trapped);
    expect(max.reads()).toBe(1);
    expect(held.tryReceive()).toBe(7);

    for (const field of ['reason', 'discard'] as const) {
      const closeTrap = failingField<CloseOptions>({}, field, trapped);
      expect(thrownNow(() => held.close(closeTrap.options))).toBe(trapped);
      expect(closeTrap.reads()).toBe(1);
      expect([held.closed, held.closeReason]).toStrictEqual([false, undefined]);
    }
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

  it('[B-Queue-coreconc03-21] [regression] abort skips a reader and the committed item stays', async () => {
    const reason = Symbol('R');
    const before = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const waitingReader = abortController();
    const skipped = before.receive({ signal: waitingReader.signal });
    const target = before.receive();
    waitingReader.abort(reason);
    expect(before.trySend(6)).toBe(true);
    await expect(skipped).rejects.toBe(reason);
    await expect(target).resolves.toBe(6);

    const committed = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const controller = abortController();
    const held = committed.receive({ signal: controller.signal });
    expect(committed.trySend(1)).toBe(true);
    controller.abort(reason);
    await expect(held).resolves.toBe(1);
    expect(committed.tryReceive()).toBeUndefined();

    const closed = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
    const kept = closed.receive();
    expect(closed.trySend(1)).toBe(true);
    expect(closed.close()).toBe(true);
    await expect(kept).resolves.toBe(1);
    await expect(closed.done).resolves.toBeUndefined();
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
    expect(queuedSender.tryReceive()).toBe(5);
    expect(queuedSender.tryReceive()).toBeUndefined();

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

    for (const consume of [takeDirect, waitThenDrain, batchOfTwo]) {
      await expect(cancelAndDeliver(consume, 'abort first', reason)).resolves.toStrictEqual({
        ended: reason,
        all: [1],
      });
    }
    for (const consume of [takeDirect, waitThenDrain]) {
      await expect(cancelAndDeliver(consume, 'delivery first', reason)).resolves.toStrictEqual({
        ended: 'returned',
        all: [1],
      });
    }
    await expect(cancelAndDeliver(batchOfTwo, 'delivery first', reason)).resolves.toStrictEqual({
      ended: reason,
      all: [1],
    });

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
    expect(getEventListeners(received.signal, 'abort')).toHaveLength(1);
    expect(queue.trySend(7)).toBe(true);
    await expect(pending).resolves.toBe(7);
    expect(getEventListeners(received.signal, 'abort')).toHaveLength(0);
    received.abort(Symbol('later'));
    expect(queue.size).toBe(0);

    const sent = abortController();
    const writer = channel<number>(1);
    expect(writer.trySend(3)).toBe(true);
    const blocked = writer.send(8, { signal: sent.signal });
    const blockedProbe = settledProbe(blocked);
    await flush();
    expect(blockedProbe.isDone()).toBe(false);
    expect(getEventListeners(sent.signal, 'abort')).toHaveLength(1);
    expect(writer.tryReceive()).toBe(3);
    await expect(blocked).resolves.toBe(true);
    expect(getEventListeners(sent.signal, 'abort')).toHaveLength(0);
    sent.abort(Symbol('later'));
    expect(writer.size).toBe(1);
    expect(writer.tryReceive()).toBe(8);

    const fake = abortController();
    const full = channel<number>(1);
    expect(full.trySend(1)).toBe(true);
    const pushed = full.send(2, { signal: fake.signal });
    const pushedProbe = settledProbe(pushed);
    expect(getEventListeners(fake.signal, 'abort')).toHaveLength(1);
    fake.signal.dispatchEvent(new Event('abort'));
    await flush();
    expect(pushedProbe.isDone()).toBe(false);
    const pushReason = Symbol('push');
    fake.abort(pushReason);
    await expect(pushed).rejects.toBe(pushReason);
    expect(getEventListeners(fake.signal, 'abort')).toHaveLength(0);
    expect(full.tryReceiveAll()).toStrictEqual([1]);
    expect(full.trySend(9)).toBe(true);
    expect(full.tryReceive()).toBe(9);

    const synthetic = abortController();
    const live = channel<number>(1);
    const waiting = live.receive({ signal: synthetic.signal });
    const probe = settledProbe(waiting);
    expect(getEventListeners(synthetic.signal, 'abort')).toHaveLength(1);
    synthetic.signal.dispatchEvent(new Event('abort'));
    await flush();
    expect(probe.isDone()).toBe(false);
    const reason = Symbol('R');
    synthetic.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(getEventListeners(synthetic.signal, 'abort')).toHaveLength(0);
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

    const installReason = Symbol('install');
    const installing = abortController();
    onInstall(installing.signal, () => {
      installing.abort(installReason);
    });
    const strand = channel<number>(1);
    await expect(strand.receive({ signal: installing.signal })).rejects.toBe(installReason);
    expect(getEventListeners(installing.signal, 'abort')).toHaveLength(0);
    expect(strand.trySend(4)).toBe(true);
    expect(strand.tryReceive()).toBe(4);

    const sending = abortController();
    onInstall(sending.signal, () => {
      sending.abort(installReason);
    });
    const jammed = channel<number>(1);
    expect(jammed.trySend(1)).toBe(true);
    await expect(jammed.send(2, { signal: sending.signal })).rejects.toBe(installReason);
    expect(getEventListeners(sending.signal, 'abort')).toHaveLength(0);
    expect(jammed.tryReceiveAll()).toStrictEqual([1]);
    expect(jammed.trySend(3)).toBe(true);
    expect(jammed.tryReceive()).toBe(3);

    const installError = new Error('listener installation');
    const deafReader = abortController();
    failInstall(deafReader.signal, installError);
    const unread = channel<number>(1);
    await expect(unread.receive({ signal: deafReader.signal })).rejects.toBe(installError);
    expect(getEventListeners(deafReader.signal, 'abort')).toHaveLength(0);
    expect(unread.trySend(5)).toBe(true);
    expect(unread.size).toBe(1);
    expect(unread.tryReceive()).toBe(5);

    const deafSender = abortController();
    failInstall(deafSender.signal, installError);
    const unsent = channel<number>(1);
    expect(unsent.trySend(1)).toBe(true);
    await expect(unsent.send(2, { signal: deafSender.signal })).rejects.toBe(installError);
    expect(getEventListeners(deafSender.signal, 'abort')).toHaveLength(0);
    expect(unsent.tryReceiveAll()).toStrictEqual([1]);
    expect(unsent.trySend(6)).toBe(true);
    expect(unsent.tryReceive()).toBe(6);

    const lateReader = abortController();
    onInstall(lateReader.signal, () => panic(installError));
    const unheard = channel<number>(1);
    await expect(unheard.receive({ signal: lateReader.signal })).rejects.toBe(installError);
    expect(getEventListeners(lateReader.signal, 'abort')).toHaveLength(0);
    expect(unheard.trySend(7)).toBe(true);
    expect(unheard.size).toBe(1);
    expect(unheard.tryReceive()).toBe(7);

    const lateSender = abortController();
    onInstall(lateSender.signal, () => panic(installError));
    const unqueued = channel<number>(1);
    expect(unqueued.trySend(1)).toBe(true);
    await expect(unqueued.send(2, { signal: lateSender.signal })).rejects.toBe(installError);
    expect(getEventListeners(lateSender.signal, 'abort')).toHaveLength(0);
    expect(unqueued.tryReceiveAll()).toStrictEqual([1]);
    expect(unqueued.trySend(8)).toBe(true);
    expect(unqueued.tryReceive()).toBe(8);
    expect(unqueued.tryReceive()).toBeUndefined();
  });
});
