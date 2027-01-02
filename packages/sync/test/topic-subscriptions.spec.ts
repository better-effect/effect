import { getEventListeners } from 'node:events';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { isFunction } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { topic } from '../src/index.ts';
import { publishEach, put, takeCount } from './support/topic.ts';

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

describe('sync/topic', () => {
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
