import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { channel, topic } from '../src/index.ts';

describe('temporary check of review findings', () => {
  it('F01 a shared signal rejects the publish and the read, in both orders', async () => {
    for (const publishFirst of [true, false]) {
      const hub = topic<number>(1);
      using fast = hub.subscribe();
      using slow = hub.subscribe();
      expect(hub.tryPublish(1)).toBe(true);
      expect(fast.tryReceive()).toBe(1);
      const controller = abortController();
      const { signal } = controller;
      const early = publishFirst ? hub.publish(2, { signal }) : undefined;
      const read = fast.receive({ signal });
      const waiting = early ?? hub.publish(2, { signal });
      expect(hub.close()).toBe(true);
      controller.abort('stop');
      await expect(waiting).rejects.toBe('stop');
      await expect(read).rejects.toBe('stop');
      expect(slow.tryReceiveAll()).toStrictEqual([1]);
    }
  });

  it('F02 an abort listener that reads does not admit the canceled publish', async () => {
    const hub = topic<number>(1, { replay: 1 });
    using sub = hub.subscribe();
    expect(hub.tryPublish(1)).toBe(true);
    const controller = abortController();
    controller.signal.addEventListener('abort', () => sub.tryReceive());
    const waiting = hub.publish(2, { signal: controller.signal });
    controller.abort('stop');
    await expect(waiting).rejects.toBe('stop');
    expect(sub.size).toBe(0);
    using late = hub.subscribe();
    expect(late.tryReceiveAll()).toStrictEqual([1]);
  });

  it('F03 an abort listener that publishes does not feed the canceled read', async () => {
    const hub = topic<number>(1);
    using sub = hub.subscribe();
    const controller = abortController();
    controller.signal.addEventListener('abort', () => hub.tryPublish(7));
    const read = sub.receive({ signal: controller.signal });
    controller.abort('stop');
    await expect(read).rejects.toBe('stop');
    expect(sub.tryReceive()).toBe(7);
  });

  it('F04 a channel discard and a capacity-zero take reject a canceled send', async () => {
    for (const act of ['discard', 'take']) {
      const queue = channel<number>(0);
      const controller = abortController();
      controller.signal.addEventListener('abort', () => {
        if (act === 'discard') queue.close({ discard: true });
        else expect(queue.tryReceive()).toBeUndefined();
      });
      const sent = queue.send(1, { signal: controller.signal });
      controller.abort('stop');
      await expect(sent).rejects.toBe('stop');
    }
  });

  it('F05 an object that cannot be converted gives a RangeError', () => {
    for (const value of [Object.create(null), { toString: 1 }]) {
      const bad = value as never;
      const hub = topic<number>(1);
      using sub = hub.subscribe();
      expect(hub.tryPublish(1)).toBe(true);
      expect(() => topic<number>(bad)).toThrow(RangeError);
      expect(() => topic<number>(1, { replay: bad })).toThrow(RangeError);
      expect(() => topic<number>(1, { overflow: bad })).toThrow(RangeError);
      expect(() => sub.tryReceiveAll({ max: bad })).toThrow(RangeError);
      expect(() => channel<number>(bad)).toThrow(RangeError);
      expect(() => channel<number>(1, { overflow: bad })).toThrow(RangeError);
      expect(() => channel<number>(1, { handOff: bad })).toThrow(RangeError);
      expect(() => channel<number>(1).tryReceiveAll({ max: bad })).toThrow(RangeError);
      expect(sub.size).toBe(1);
    }
  });
});
