import { getEventListeners } from 'node:events';
import { causeOf, op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Channel } from '../src/index.ts';
import { channel } from '../src/index.ts';
import { duringReceive } from './support/channel.ts';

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

describe('sync/channel part 2', () => {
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
