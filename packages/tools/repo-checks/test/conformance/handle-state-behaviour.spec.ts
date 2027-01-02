import { memo } from '@better-effect/cache';
import { op, panic, run, scope } from '@better-effect/core';
import { fakeClock } from '@better-effect/kernel';
import type { Receiver, Sender } from '@better-effect/sync';
import { channel, gate, semaphore, taskMap, topic } from '@better-effect/sync';
import { describe, expect, it } from '@rstest/core';

const READS = 5;
const LONG_MS = 60_000;

function stretch<T>(read: () => T): readonly T[] {
  return Array.from({ length: READS }, () => read());
}

const same = <T>(value: T): readonly T[] => stretch(() => value);

const settles = op('settles')(async () => {
  await Promise.resolve();
  return 'settled';
});

const breaks = op('breaks')(async () => {
  await Promise.resolve();
  return panic(new TypeError('broken'));
});

const waits = op('waits')(async (ctx) => {
  await ctx.sleep(LONG_MS, { signal: ctx.signal });
  return 'woke';
});

describe('[conformance] state a user reads on a handle changes only between tasks (PC-017)', () => {
  it('[HSS-03] [regression] Scope.size holds while three children settle', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const tasks = [group.spawn(settles), group.spawn(settles), group.spawn(settles)];
          reads.push(...stretch(() => group.size));
          await Promise.all(tasks.map(async ({ done }) => done));
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(3), 0]);
  });

  it('[HSS-04] [regression] Scope.size changes by the own spawn and at the await', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          reads.push(group.size);
          const task = group.spawn(settles);
          reads.push(group.size);
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([0, 1, 0]);
  });

  it('[HSS-05] [regression] Scope.size holds while a child breaks', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(breaks);
          reads.push(...stretch(() => group.size));
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('defect');
    expect(reads).toStrictEqual([...same(1), 0]);
  });

  it('[HSS-06] [regression] Scope.size holds after the own abort of a child', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(waits);
          task.abort('stop');
          reads.push(...stretch(() => group.size));
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(1), 0]);
  });

  it('[HSS-07] [regression] Scope.size holds after the own abort of the scope', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          group.spawn(waits);
          group.spawn(waits);
          const ended = group.abort('stop');
          reads.push(...stretch(() => group.size));
          await ended;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(2), 0]);
  });

  it('[HSS-08] [regression] FakeClock.pending holds until the clock advances', async () => {
    const clock = fakeClock();
    const sleepers = [clock.sleep(20), clock.sleep(10)];
    expect(stretch(() => [...clock.pending()])).toStrictEqual(same([10, 20]));
    await clock.advance(20);
    await Promise.all(sleepers);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-09] [regression] FakeClock.pending holds during an advance that nobody awaits yet', async () => {
    const clock = fakeClock();
    const sleeper = clock.sleep(10);
    const moved = clock.advance(25);
    const reads = stretch(() => [...clock.pending()]);
    expect(reads).toStrictEqual(same(reads[0]));
    await moved;
    await sleeper;
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-10] [regression] FakeClock.pending holds after an advance that is refused', async () => {
    const clock = fakeClock();
    const sleeper = clock.sleep(10);
    const refused = async (): Promise<void> => {
      await clock.advance(-1);
    };
    await expect(refused()).rejects.toThrow(RangeError);
    expect(stretch(() => [...clock.pending()])).toStrictEqual(same([10]));
    await clock.advance(10);
    await sleeper;
  });

  it('[HSS-11] [regression] FakeClock.pending holds after the own abort of a sleeping child', async () => {
    const clock = fakeClock();
    const sleeps = op('sleeps')(async (ctx) => {
      await clock.sleep(20, { signal: ctx.signal });
      return 'woke';
    });
    const reads: (readonly number[])[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(sleeps);
          await clock.advance(0);
          expect(clock.pending()).toStrictEqual([20]);
          task.abort('stop');
          reads.push(...stretch(() => [...clock.pending()]));
          await task.done;
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual(same(reads[0]));
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-12] [regression] Gate.closed holds until the released waiter runs', async () => {
    const door = gate();
    const closeOnResume = async (): Promise<void> => {
      await door.wait();
      door.close();
    };
    const waiter = closeOnResume();
    door.open();
    expect(stretch(() => door.closed)).toStrictEqual(same(false));
    await waiter;
    expect(door.closed).toBe(true);
  });

  it('[HSS-14] [regression] Memoized.size holds until a queued invalidation runs', async () => {
    const lengthOf = memo(
      (key: string) =>
        op('length-of')(async () => {
          await Promise.resolve();
          return key.length;
        }),
      { clock: fakeClock(), ttl: LONG_MS },
    );
    const invalidateLater = async (): Promise<void> => {
      await Promise.resolve();
      lengthOf.invalidate('a');
    };
    lengthOf.set('a', 1);
    const invalidated = invalidateLater();
    expect(stretch(() => lengthOf.size)).toStrictEqual(same(1));
    await invalidated;
    expect(lengthOf.size).toBe(0);
  });

  it('[HSS-22] [regression] Receiver.size holds until a queued send runs', async () => {
    const queue = channel<number>(3);
    const reader: Receiver<number> = queue;
    const sendLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(queue.trySend(3)).toBe(true);
    };
    expect([queue.trySend(1), queue.trySend(2)]).toStrictEqual([true, true]);
    const sent = sendLater();
    expect(stretch(() => reader.size)).toStrictEqual(same(2));
    await sent;
    expect(reader.size).toBe(3);
  });

  it('[HSS-23] [regression] Sender.closed holds until a queued close runs', async () => {
    const queue = channel<number>(1);
    const writer: Sender<number> = queue;
    const closeLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(queue.close()).toBe(true);
    };
    const ended = closeLater();
    expect(stretch(() => writer.closed)).toStrictEqual(same(false));
    await ended;
    expect(writer.closed).toBe(true);
  });

  it('[HSS-24] [regression] Receiver.closed holds until the released receive resumes', async () => {
    const queue = channel<number>(1);
    const reader: Receiver<number> = queue;
    const closeOnItem = async (): Promise<void> => {
      expect(await reader.receive()).toBe(7);
      expect(queue.close()).toBe(true);
    };
    const ended = closeOnItem();
    expect(queue.trySend(7)).toBe(true);
    expect(stretch(() => reader.closed)).toStrictEqual(same(false));
    await ended;
    expect(reader.closed).toBe(true);
  });

  it('[HSS-25] [regression] TaskMap.size holds while two tasks settle', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          using tasks = taskMap(group);
          const started = [tasks.run('a', settles), tasks.run('b', settles)];
          reads.push(...stretch(() => tasks.size));
          await Promise.all(started.map(async ({ done }) => done));
          reads.push(tasks.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(2), 0]);
  });

  it('[HSS-283-1] Semaphore.available holds until the holder ends its block', async () => {
    const sem = semaphore(2);
    const holdOne = async (): Promise<void> => {
      using permit = await sem.acquire();
      expect(permit.permits).toBe(1);
      await Promise.resolve();
    };
    const ended = holdOne();
    expect(stretch(() => sem.available)).toStrictEqual(same(1));
    await ended;
    expect(sem.available).toBe(2);
  });

  it('[HSS-282-1] Subscription.size holds until a queued publish runs', async () => {
    const hub = topic<number>(3);
    using sub = hub.subscribe();
    const publishLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(hub.tryPublish(2)).toBe(true);
    };
    expect(hub.tryPublish(1)).toBe(true);
    const published = publishLater();
    expect(stretch(() => sub.size)).toStrictEqual(same(1));
    await published;
    expect(sub.size).toBe(2);
  });

  it('[HSS-282-2] Topic.closed holds until a queued close runs', async () => {
    const hub = topic<number>(1);
    const closeLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(hub.close()).toBe(true);
    };
    const ended = closeLater();
    expect(stretch(() => hub.closed)).toStrictEqual(same(false));
    await ended;
    expect(hub.closed).toBe(true);
  });
});
