import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Subscription, Topic } from '../src/index.ts';
import { topic } from '../src/index.ts';

function put(hub: Topic<number>, values: readonly number[]): void {
  for (const value of values) expect(hub.tryPublish(value)).toBe(true);
}

async function rest(sub: Subscription<number>): Promise<readonly number[]> {
  const taken: number[] = [];
  for await (const value of sub) taken.push(value);
  return taken;
}

describe('sync/topic close', () => {
  it('[B-PubSub-coreconc03-17] a discarding close ends every read at once', async () => {
    for (const graceful of [false, true]) {
      const hub = topic<number>(2, { replay: 1 });
      put(hub, [1]);
      using waiting = hub.subscribe();
      expect(waiting.tryReceive()).toBe(1);
      const read = waiting.receive();
      using holding = hub.subscribe();
      expect(holding.size).toBe(1);
      if (graceful) expect(hub.close()).toBe(true);
      expect(hub.close({ discard: true })).toBe(!graceful);
      expect(holding.size).toBe(0);
      await expect(read).resolves.toBeUndefined();
      await expect(holding.receive()).resolves.toBeUndefined();
      await expect(waiting.receive()).resolves.toBeUndefined();
    }
  });

  it('[B-PubSub-coreconc03-21] a loop over an empty subscription ends at the close', async () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    const all = rest(sub);
    const probe = settledProbe(all);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(hub.close({ discard: true })).toBe(true);
    await expect(all).resolves.toStrictEqual([]);
  });

  it('[B-PubSub-coreconc03-22] a closed topic refuses each publish', async () => {
    for (const discard of [false, true]) {
      const hub = topic<number>(2);
      using sub = hub.subscribe();
      expect(hub.close({ discard })).toBe(true);
      await expect(hub.publish(1)).resolves.toBe(false);
      expect(hub.tryPublish(2)).toBe(false);
      expect(sub.size).toBe(0);
      expect(hub.close()).toBe(false);
    }
  });

  it('[B-PubSub-coreconc03-23] a graceful close delivers what each subscription holds', async () => {
    const hub = topic<number>(2);
    using holding = hub.subscribe();
    using reading = hub.subscribe();
    const all = rest(reading);
    put(hub, [1, 0]);
    expect(hub.close()).toBe(true);
    await expect(all).resolves.toStrictEqual([1, 0]);
    expect(await rest(holding)).toStrictEqual([1, 0]);
    await expect(holding.receive()).resolves.toBeUndefined();
  });

  it('[B-PubSub-coreconc03-24] the end of a full dropping topic is never dropped', async () => {
    const hub = topic<number>(1, { overflow: 'drop' });
    using sub = hub.subscribe();
    put(hub, [1]);
    expect(hub.tryPublish(2)).toBe(false);
    expect(hub.close()).toBe(true);
    await expect(sub.receive()).resolves.toBe(1);
    await expect(sub.receive()).resolves.toBeUndefined();
  });

  it('[B-PubSub-coreconc03-26] a publish that waits at the close is still delivered', async () => {
    const hub = topic<number>(1);
    using fast = hub.subscribe();
    using slow = hub.subscribe();
    put(hub, [1]);
    expect(fast.tryReceive()).toBe(1);
    const waiting = hub.publish(2);
    const fastRest = rest(fast);
    const probe = settledProbe(fastRest);
    expect(hub.close()).toBe(true);
    await expect(hub.publish(3)).resolves.toBe(false);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(await rest(slow)).toStrictEqual([1, 2]);
    await expect(waiting).resolves.toBe(true);
    await expect(fastRest).resolves.toStrictEqual([2]);
  });

  it('[B-TxPubSub-coreconc05-08] a second close leaves the topic closed', async () => {
    const hub = topic<number>(1);
    expect(hub.close({ discard: true })).toBe(true);
    await expect(hub.publish(1)).resolves.toBe(false);
    expect(hub.close({ discard: true })).toBe(false);
    expect(hub.closed).toBe(true);
  });

  it('[B-TxPubSub-coreconc05-09] done is pending until the close', async () => {
    const hub = topic<number>(1);
    const probe = settledProbe(hub.done);
    await flush();
    expect(probe.isDone()).toBe(false);
    expect(hub.close({ reason: new Error('stopped') })).toBe(true);
    await expect(hub.done).resolves.toBeUndefined();
  });

  it('[B-TxPubSub-coreconc05-10] a subscription can be disposed before and after a close', () => {
    const hub = topic<number>(1);
    const before = hub.subscribe();
    const after = hub.subscribe();
    before[Symbol.dispose]();
    expect(hub.close({ discard: true })).toBe(true);
    after[Symbol.dispose]();
    before[Symbol.dispose]();
    expect(hub.subscribers).toBe(0);
  });

  it('[topic:10] the first reason stays and each subscription shows it', () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    put(hub, [1]);
    expect([hub.closeReason, sub.closeReason]).toStrictEqual([undefined, undefined]);
    expect(hub.close({ reason: 'first' })).toBe(true);
    expect(sub.size).toBe(1);
    expect(hub.close({ reason: 'second', discard: true })).toBe(false);
    expect([hub.closeReason, sub.closeReason, sub.size]).toStrictEqual(['first', 'first', 0]);
    const plain = topic<number>(1);
    expect(plain.close()).toBe(true);
    expect(plain.close({ reason: 'late' })).toBe(false);
    expect(plain.closeReason).toBeUndefined();
  });

  it('[topic:11] a subscription made after the close has ended and gets no replay', async () => {
    const hub = topic<number>(1, { replay: 1 });
    put(hub, [1]);
    expect(hub.close({ reason: 'over' })).toBe(true);
    using sub = hub.subscribe();
    expect([sub.size, sub.closeReason, hub.subscribers]).toStrictEqual([0, 'over', 0]);
    await expect(sub.receive()).resolves.toBeUndefined();
  });

  it('[topic:12] a discarding close refuses the publish that waits', async () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    put(hub, [1]);
    const waiting = hub.publish(2);
    expect(hub.close({ discard: true })).toBe(true);
    await expect(waiting).resolves.toBe(false);
    expect(await rest(sub)).toStrictEqual([]);
  });

  it('[topic:13] an abort of the last waiting publish ends a closed topic', async () => {
    const hub = topic<number>(1);
    using fast = hub.subscribe();
    using slow = hub.subscribe();
    put(hub, [1]);
    expect(fast.tryReceive()).toBe(1);
    const controller = abortController();
    const reason = Symbol('left');
    const waiting = hub.publish(2, { signal: controller.signal });
    const read = fast.receive();
    expect(hub.close()).toBe(true);
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    await expect(read).resolves.toBeUndefined();
    expect(await rest(slow)).toStrictEqual([1]);
  });

  it('[topic:15] a later discard refuses the publish that waited at the close', async () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    put(hub, [1]);
    const waiting = hub.publish(2);
    expect(hub.close()).toBe(true);
    expect(hub.close({ discard: true })).toBe(false);
    await expect(waiting).resolves.toBe(false);
    expect(await rest(sub)).toStrictEqual([]);
  });
});
