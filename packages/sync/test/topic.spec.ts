import { getEventListeners } from 'node:events';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { panic, settleSync } from '@better-effect/kernel';
import { isFunction } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Overflow, Subscription, Topic } from '../src/index.ts';
import { gate, topic } from '../src/index.ts';

const MODES: readonly Overflow[] = Object.freeze(['wait', 'drop', 'slide']);
const NOT_COUNTS: readonly number[] = Object.freeze([
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
]);

type Collector = (options: {
  readonly type: 'major';
  readonly execution: 'async';
}) => Promise<void>;

const isCollector = (value: unknown): value is Collector => isFunction(value);

async function collectGarbage(): Promise<void> {
  setFlagsFromString('--expose-gc');
  const collector: unknown = runInNewContext('gc');
  for (let round = 0; round < 3; round += 1) {
    if (isCollector(collector)) await collector({ type: 'major', execution: 'async' });
  }
}

function put(hub: Topic<number>, values: readonly number[]): void {
  for (const value of values) expect(hub.tryPublish(value)).toBe(true);
}

async function takeCount(sub: Subscription<number>, count: number): Promise<readonly number[]> {
  const taken: number[] = [];
  while (taken.length < count) {
    const next = await sub.receive();
    if (next === undefined) return taken;
    taken.push(next);
  }
  return taken;
}

async function publishEach(hub: Topic<number>, values: readonly number[]): Promise<void> {
  for (const value of values) expect(await hub.publish(value)).toBe(true);
}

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

  it('[B-TxPubSub-coreconc05-05] a publish waits until the full subscription reads', async () => {
    const hub = topic<number>(2, { replay: 1 });
    using sub = hub.subscribe();
    put(hub, [1, 2]);
    const third = hub.publish(3);
    const probe = settledProbe(third);
    await flush();
    expect(probe.isDone()).toBe(false);
    await expect(sub.receive()).resolves.toBe(1);
    await expect(third).resolves.toBe(true);
    expect(sub.tryReceiveAll()).toStrictEqual([2, 3]);
    using late = hub.subscribe();
    expect(late.tryReceiveAll()).toStrictEqual([3]);
  });

  it('[B-TxPubSub-coreconc05-06] drop refuses the new message and slide the oldest', async () => {
    const dropping = topic<number>(2, { overflow: 'drop' });
    using kept = dropping.subscribe();
    put(dropping, [1, 2]);
    await expect(dropping.publish(3)).resolves.toBe(false);
    expect(kept.tryReceiveAll()).toStrictEqual([1, 2]);
    const sliding = topic<number>(2, { overflow: 'slide' });
    using moved = sliding.subscribe();
    put(sliding, [1, 2]);
    await expect(sliding.publish(3)).resolves.toBe(true);
    expect(moved.tryReceiveAll()).toStrictEqual([2, 3]);
  });

  it('[topic:6] drop delivers to the subscriptions with room', () => {
    const hub = topic<number>(1, { overflow: 'drop' });
    using slow = hub.subscribe();
    using fast = hub.subscribe();
    put(hub, [1]);
    expect(hub.tryPublish(2)).toBe(false);
    expect(fast.tryReceive()).toBe(1);
    expect(hub.tryPublish(3)).toBe(true);
    expect(fast.tryReceiveAll()).toStrictEqual([3]);
    expect(slow.tryReceiveAll()).toStrictEqual([1]);
  });

  it('[topic:7] the slowest subscription holds a publish until it leaves', async () => {
    const hub = topic<number>(1);
    const slow = hub.subscribe();
    using fast = hub.subscribe();
    put(hub, [1]);
    expect(fast.tryReceive()).toBe(1);
    const second = hub.publish(2);
    const probe = settledProbe(second);
    await flush();
    expect([probe.isDone(), fast.size, hub.tryPublish(9)]).toStrictEqual([false, 0, false]);
    slow[Symbol.dispose]();
    await expect(second).resolves.toBe(true);
    expect(fast.tryReceiveAll()).toStrictEqual([2]);
  });

  it('[B-PubSub-coreconc03-02] slide leaves each subscription its last messages', async () => {
    for (const capacity of [1, 2, 3]) {
      const hub = topic<number>(capacity, { overflow: 'slide' });
      using first = hub.subscribe();
      using second = hub.subscribe();
      const values = Array.from({ length: capacity + 2 }, (_, index) => index);
      put(hub, values);
      expect(await takeCount(first, capacity)).toStrictEqual(values.slice(-capacity));
      expect(first.tryReceiveAll({ max: capacity })).toStrictEqual([]);
      expect(second.tryReceiveAll()).toStrictEqual(values.slice(-capacity));
    }
  });

  it('[B-PubSub-coreconc03-03] disposing one subscription leaves the other as it was', () => {
    const hub = topic<number>(2, { overflow: 'slide' });
    using kept = hub.subscribe();
    {
      using left = hub.subscribe();
      put(hub, [1, 2, 3]);
      expect(left.size).toBe(2);
    }
    expect(hub.subscribers).toBe(1);
    expect(kept.tryReceiveAll()).toStrictEqual([2, 3]);
  });

  it('[B-PubSub-coreconc03-09] a topic with no subscription keeps nothing', () => {
    const hub = topic<number>(1);
    put(hub, [1, 2]);
    expect(hub.subscribers).toBe(0);
    using sub = hub.subscribe();
    expect(sub.size).toBe(0);
  });

  it('[B-TxPubSub-coreconc05-03] a publish to nobody is accepted', async () => {
    const hub = topic<number>(2, { overflow: 'drop' });
    await expect(hub.publish(0)).resolves.toBe(true);
    const seen: number[] = [];
    {
      using sub = hub.subscribe();
      await publishEach(hub, [1, 2]);
      seen.push(...sub.tryReceiveAll());
    }
    await expect(hub.publish(3)).resolves.toBe(true);
    expect(seen).toStrictEqual([1, 2]);
  });

  it('[B-PubSub-coreconc03-11] a disposed subscription gives its room back', () => {
    const hub = topic<number>(1);
    const old = hub.subscribe();
    put(hub, [1]);
    old[Symbol.dispose]();
    using fresh = hub.subscribe();
    put(hub, [2]);
    expect(fresh.size).toBe(1);
    expect(fresh.tryReceive()).toBe(2);
  });

  it('[B-PubSub-coreconc03-12] a message that left the replay window can be collected', async () => {
    const hub = topic<object>(1, { replay: 1 });
    const publishPair = (): readonly WeakRef<object>[] => {
      const pair = [{ id: 1 }, { id: 2 }];
      for (const value of pair) expect(hub.tryPublish(value)).toBe(true);
      return pair.map((value) => new WeakRef(value));
    };
    const [first, last] = publishPair();
    await flush();
    await collectGarbage();
    expect(first?.deref()).toBeUndefined();
    expect(last?.deref()).toStrictEqual({ id: 2 });
    using sub = hub.subscribe();
    expect(sub.size).toBe(1);
  });

  it('[B-PubSub-coreconc03-13] replay comes before the live messages of a sliding topic', () => {
    const hub = topic<number>(4, { overflow: 'slide', replay: 3 });
    using early = hub.subscribe();
    put(hub, [1, 2, 3, 4, 5, 6]);
    using late = hub.subscribe();
    put(hub, [7, 8, 9, 10, 11]);
    expect(late.tryReceiveAll()).toStrictEqual([4, 5, 6, 8, 9, 10, 11]);
    expect(early.tryReceiveAll()).toStrictEqual([8, 9, 10, 11]);
  });

  it('[B-PubSub-coreconc03-14] each new subscription starts from the current window', async () => {
    const hub = topic<number>(8, { replay: 3 });
    put(hub, [1, 2, 3, 4, 5]);
    using first = hub.subscribe();
    expect(await takeCount(first, 3)).toStrictEqual([3, 4, 5]);
    put(hub, [6]);
    using second = hub.subscribe();
    expect(await takeCount(second, 3)).toStrictEqual([4, 5, 6]);
  });

  it('[B-PubSub-coreconc03-15] size counts replayed and live messages', () => {
    const hub = topic<number>(8, { replay: 3 });
    put(hub, [1, 2, 3, 4, 5]);
    using first = hub.subscribe();
    put(hub, [6]);
    using second = hub.subscribe();
    expect([first.size, second.size]).toStrictEqual([4, 3]);
    expect(first.tryReceiveAll({ max: 2 })).toStrictEqual([3, 4]);
    expect(first.tryReceiveAll({ max: 2 })).toStrictEqual([5, 6]);
    expect(second.tryReceiveAll({ max: 3 })).toStrictEqual([4, 5, 6]);
  });

  it('[B-PubSub-coreconc03-16] replay is on top of the capacity and skips refused ones', () => {
    const hub = topic<number>(2, { overflow: 'drop', replay: 3 });
    put(hub, [1, 2, 3]);
    using sub = hub.subscribe();
    expect(sub.size).toBe(3);
    put(hub, [4, 5]);
    expect(hub.tryPublish(6)).toBe(false);
    using late = hub.subscribe();
    expect(late.tryReceiveAll()).toStrictEqual([3, 4, 5]);
    expect(sub.tryReceiveAll()).toStrictEqual([1, 2, 3, 4, 5]);
  });

  it('[B-TxPubSub-coreconc05-07] size follows each publish and each read', () => {
    const hub = topic<number>(2);
    using sub = hub.subscribe();
    const sizes = [sub.size];
    put(hub, [1]);
    sizes.push(sub.size);
    put(hub, [2]);
    sizes.push(sub.size);
    expect(sub.tryReceive()).toBe(1);
    sizes.push(sub.size);
    expect(sizes).toStrictEqual([0, 1, 2, 1]);
  });

  it('[B-PubSub-coreconc03-19] a disposed subscription ends every read', async () => {
    const hub = topic<number>(1, { replay: 1 });
    put(hub, [1]);
    const sub = hub.subscribe();
    expect(sub.tryReceive()).toBe(1);
    const waiting = sub.receive();
    sub[Symbol.dispose]();
    sub[Symbol.dispose]();
    await expect(waiting).resolves.toBeUndefined();
    await expect(sub.receive()).resolves.toBeUndefined();
    put(hub, [2]);
    expect([sub.size, hub.subscribers]).toStrictEqual([0, 0]);
  });

  it('[B-PubSub-coreconc03-18] an aborted read loses no message', async () => {
    for (const capacity of [1, 4]) {
      const hub = topic<number>(capacity, { overflow: 'drop' });
      using sub = hub.subscribe();
      const controller = abortController();
      const reason = Symbol('left');
      const waiting = sub.receive({ signal: controller.signal });
      expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);
      controller.abort(reason);
      await expect(waiting).rejects.toBe(reason);
      await expect(sub.receive({ signal: controller.signal })).rejects.toBe(reason);
      expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
      await expect(hub.publish(42)).resolves.toBe(true);
      await expect(sub.receive()).resolves.toBe(42);
    }
  });

  it('[B-PubSub-coreconc03-20] an aborted publish reaches nobody', async () => {
    const hub = topic<number>(1, { replay: 2 });
    using sub = hub.subscribe();
    put(hub, [1]);
    const controller = abortController();
    const reason = Symbol('left');
    const waiting = hub.publish(2, { signal: controller.signal });
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    await expect(hub.publish(3, { signal: controller.signal })).rejects.toBe(reason);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    expect(sub.tryReceiveAll()).toStrictEqual([1]);
    expect(sub.tryReceiveAll({ max: 1 })).toStrictEqual([]);
    using late = hub.subscribe();
    expect(late.tryReceiveAll()).toStrictEqual([1]);
  });

  it('[topic:8] a subscriber that publishes from its loop does not recurse', async () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    const last = 5000;
    put(hub, [0]);
    let seen = await sub.receive();
    while (seen !== undefined && seen < last) {
      expect(await hub.publish(seen + 1)).toBe(true);
      seen = await sub.receive();
    }
    expect(seen).toBe(last);
    put(hub, [1]);
    expect(hub.tryPublish(2)).toBe(false);
    expect(sub.size).toBe(1);
  });

  it('[topic:9] leaving a loop early disposes the subscription', async () => {
    const hub = topic<number>(2);
    const sub = hub.subscribe();
    put(hub, [1, 2]);
    for await (const value of sub) {
      expect(value).toBe(1);
      break;
    }
    expect([hub.subscribers, sub.size, hub.closed]).toStrictEqual([0, 0, false]);
  });
});
