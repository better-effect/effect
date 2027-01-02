import { panic, settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import type { Overflow, Subscription } from '../src/index.ts';
import { gate, topic } from '../src/index.ts';
import { publishEach, put, takeCount } from './support/topic.ts';

const MODES: readonly Overflow[] = Object.freeze(['wait', 'drop', 'slide']);
const NOT_COUNTS: readonly number[] = Object.freeze([
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
]);

function thrownNow(thunk: () => unknown): unknown {
  const settled = settleSync(thunk);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function callUnknown(target: unknown, args: readonly unknown[]): unknown {
  return typeof target === 'function' ? Reflect.apply(target, undefined, args) : undefined;
}

describe('sync/topic', () => {
  it('[B-TxPubSub-coreconc05-01] a new topic reports its capacity and is open', () => {
    const wide = topic<number>(16);
    expect([wide.capacity, wide.closed, wide.subscribers, wide.closeReason]).toStrictEqual([
      16,
      false,
      0,
      undefined,
    ]);
    expect(topic<number>(4, { overflow: 'drop' }).capacity).toBe(4);
    expect(topic<number>(4, { overflow: 'slide' }).capacity).toBe(4);
  });

  it('[topic:1] a late subscriber receives the last two messages in order', async () => {
    const hub = topic<number>(4, { replay: 2 });
    put(hub, [1, 2, 3]);
    using late = hub.subscribe();
    expect(late.size).toBe(2);
    await expect(late.receive()).resolves.toBe(2);
    await expect(late.receive()).resolves.toBe(3);
    expect(late.tryReceive()).toBeUndefined();
  });

  it('[topic:2] the defaults are one frozen constant that a bare call follows', async () => {
    const entry = await import('../src/index.ts');
    const defaults: unknown = Reflect.get(entry, 'TOPIC_DEFAULTS');
    expect(Object.isFrozen(defaults)).toBe(true);
    expect(defaults).toStrictEqual({ overflow: 'wait', replay: 0, discard: false });
    const hub = topic<number>(1);
    put(hub, [1]);
    using sub = hub.subscribe();
    expect(sub.size).toBe(0);
    put(hub, [2]);
    expect(hub.tryPublish(3)).toBe(false);
    expect(hub.close()).toBe(true);
    expect(sub.tryReceiveAll()).toStrictEqual([2]);
  });

  it('[topic:3] a bad count or mode throws and takes nothing', () => {
    for (const value of [0, ...NOT_COUNTS]) {
      const thrown = thrownNow(() => topic<number>(value));
      expect(thrown).toBeInstanceOf(RangeError);
      expect(String(thrown)).toContain('capacity');
    }
    for (const args of [['unbounded'], []]) {
      const thrown = thrownNow(() => Reflect.apply(topic, undefined, args));
      expect(thrown).toBeInstanceOf(RangeError);
      expect(String(thrown)).toContain('capacity');
    }
    for (const value of NOT_COUNTS) {
      const thrown = thrownNow(() => topic<number>(1, { replay: value }));
      expect(thrown).toBeInstanceOf(RangeError);
      expect(String(thrown)).toContain('replay');
    }
    const suspend = thrownNow(() => Reflect.apply(topic, undefined, [1, { overflow: 'suspend' }]));
    expect(suspend).toBeInstanceOf(RangeError);
    expect(String(suspend)).toContain('overflow');
    const hub = topic<number>(2);
    using sub = hub.subscribe();
    put(hub, [1, 2]);
    for (const value of NOT_COUNTS) {
      const thrown = thrownNow(() => sub.tryReceiveAll({ max: value }));
      expect(thrown).toBeInstanceOf(RangeError);
      expect(String(thrown)).toContain('max');
    }
    expect(sub.tryReceiveAll({ max: 0 })).toStrictEqual([]);
    expect(sub.tryReceiveAll({ max: 1 })).toStrictEqual([1]);
    expect(sub.tryReceiveAll()).toStrictEqual([2]);
  });

  it('[topic:4] each option is read once and a throwing read changes nothing', async () => {
    const reads: string[] = [];
    const live = abortController();
    const signalOnce = {
      get signal(): AbortSignal {
        reads.push('signal');
        return live.signal;
      },
    };
    const hub = topic<number>(2, {
      get overflow(): 'drop' {
        reads.push('overflow');
        return 'drop';
      },
      get replay(): number {
        reads.push('replay');
        return 1;
      },
    });
    using sub = hub.subscribe();
    await expect(hub.publish(1, signalOnce)).resolves.toBe(true);
    await expect(sub.receive(signalOnce)).resolves.toBe(1);
    put(hub, [2]);
    const batch = sub.tryReceiveAll({
      get max(): number {
        reads.push('max');
        return 1;
      },
    });
    expect(batch).toStrictEqual([2]);
    expect(reads).toStrictEqual(['overflow', 'replay', 'signal', 'signal', 'max']);
    const boom = new Error('read');
    const failing = {
      get signal(): AbortSignal {
        return panic(boom);
      },
    };
    await expect(hub.publish(3, failing)).rejects.toBe(boom);
    expect(sub.size).toBe(0);
    put(hub, [4]);
    await expect(sub.receive(failing)).rejects.toBe(boom);
    expect(
      thrownNow(() =>
        hub.close({
          reason: 'lost',
          get discard(): boolean {
            return panic(boom);
          },
        }),
      ),
    ).toBe(boom);
    expect(
      thrownNow(() =>
        hub.close({
          get reason(): string {
            return panic(boom);
          },
          discard: true,
        }),
      ),
    ).toBe(boom);
    expect([hub.closed, hub.closeReason, sub.size]).toStrictEqual([false, undefined, 1]);
    reads.length = 0;
    const closing = {
      get reason(): string {
        reads.push('reason');
        return 'done';
      },
      get discard(): boolean {
        reads.push('discard');
        return false;
      },
    };
    expect(hub.close(closing)).toBe(true);
    expect(reads.toSorted()).toStrictEqual(['discard', 'reason']);
  });

  it('[B-TxPubSub-coreconc05-04] a subscription gets what is published after it starts', async () => {
    const hub = topic<number>(4);
    put(hub, [1]);
    using first = hub.subscribe();
    using second = hub.subscribe();
    await publishEach(hub, [2, 3]);
    expect(hub.subscribers).toBe(2);
    expect(await takeCount(first, 2)).toStrictEqual([2, 3]);
    expect(second.tryReceiveAll()).toStrictEqual([2, 3]);
  });

  it('[B-PubSub-coreconc03-04] the capacity never changes what is delivered', () => {
    for (const capacity of [2, 3, 4]) {
      const hub = topic<number>(capacity);
      using first = hub.subscribe();
      using second = hub.subscribe();
      put(hub, [1, 2]);
      expect(first.tryReceiveAll()).toStrictEqual([1, 2]);
      expect(second.tryReceiveAll()).toStrictEqual([1, 2]);
    }
  });

  it('[B-PubSub-coreconc03-05] consumers that start late receive all ten messages', async () => {
    const hub = topic<number>(10);
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const door = gate();
    using first = hub.subscribe();
    using second = hub.subscribe();
    const consume = async (sub: Subscription<number>): Promise<readonly number[]> => {
      await door.wait();
      return takeCount(sub, values.length);
    };
    const both = Promise.all([consume(first), consume(second)]);
    await publishEach(hub, values);
    door.open();
    await expect(both).resolves.toStrictEqual([values, values]);
  });

  it('[B-PubSub-coreconc03-06] a consumer that keeps up loses nothing in any mode', async () => {
    for (const overflow of MODES) {
      const hub = topic<number>(4, { overflow });
      using first = hub.subscribe();
      using second = hub.subscribe();
      const both = Promise.all([takeCount(first, 6), takeCount(second, 6)]);
      await Promise.all([publishEach(hub, [1, 2, 3]), publishEach(hub, [11, 12, 13])]);
      for (const taken of await both) {
        expect(taken.filter((value) => value < 10)).toStrictEqual([1, 2, 3]);
        expect(taken.filter((value) => value > 10)).toStrictEqual([11, 12, 13]);
      }
    }
  });

  it('[B-TxPubSub-coreconc05-11] waiting publishers each keep their own order', async () => {
    const hub = topic<number>(1);
    using first = hub.subscribe();
    using second = hub.subscribe();
    const both = Promise.all([takeCount(first, 6), takeCount(second, 6)]);
    await Promise.all([publishEach(hub, [1, 2, 3]), publishEach(hub, [4, 5, 6])]);
    for (const taken of await both) {
      expect(taken.filter((value) => value < 4)).toStrictEqual([1, 2, 3]);
      expect(taken.filter((value) => value > 3)).toStrictEqual([4, 5, 6]);
    }
  });

  it('[B-PubSub-coreconc03-08] null and a symbol are ordinary messages', () => {
    const hub = topic<symbol | null>(2);
    const mark = Symbol('mark');
    using sub = hub.subscribe();
    expect(hub.tryPublish(null)).toBe(true);
    expect(hub.tryPublish(mark)).toBe(true);
    expect(sub.tryReceiveAll()).toStrictEqual([null, mark]);
  });

  it('[topic:5] an untyped undefined message is a TypeError that reaches nobody', async () => {
    const hub = topic<number>(1, { replay: 1 });
    using sub = hub.subscribe();
    const thrown = thrownNow(() => callUnknown(Reflect.get(hub, 'tryPublish'), [undefined]));
    const pending = Promise.resolve(callUnknown(Reflect.get(hub, 'publish'), [undefined]));
    for (const error of [thrown, await rejectionOf(pending)]) {
      expect(error).toBeInstanceOf(TypeError);
      expect(String(error)).toContain('null');
    }
    expect(sub.size).toBe(0);
    using late = hub.subscribe();
    expect(late.size).toBe(0);
  });
});
