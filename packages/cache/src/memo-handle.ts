import { ok, settleSync } from '@better-effect/core';
import type { Clock, Op, Result } from '@better-effect/core';
import { readClock } from './memo-slots.ts';
import type { SlotTable, StoredSlot } from './memo-slots.ts';
import type { StoreQueue } from './memo-store-queue.ts';
import type { BaseMemoOptions, MemoKey, Memoized } from './memo.ts';

export interface HandleParts<Args extends readonly unknown[], A, E, R> {
  readonly table: SlotTable<A, E>;
  readonly clock: Clock;
  readonly ttl: NonNullable<BaseMemoOptions<A, E>['ttl']>;
  readonly checkKey: (key: unknown) => MemoKey;
  readonly store: StoreQueue<A, E> | undefined;
  readonly refresh: (...args: Args) => Op<A, E, R>;
}

export function withHandle<Args extends readonly unknown[], A, E, R>(
  call: (...args: Args) => Op<A, E, R>,
  { table, clock, ttl, checkKey, store, refresh }: HandleParts<Args, A, E, R>,
): Memoized<Args, A, E, R, MemoKey> {
  const forget = (keys: readonly MemoKey[]): void => {
    store?.remove(keys);
  };

  const drop = (key: MemoKey): void => {
    table.remove(key);
    forget([key]);
  };

  const invalidate = (key?: MemoKey): void => {
    drop(checkKey(key));
  };

  const invalidateAll = (): void => {
    forget(table.removeAll());
  };

  const liveEntries = (now: number): [MemoKey, StoredSlot<A, E>][] => {
    const live: [MemoKey, StoredSlot<A, E>][] = [];
    for (const [key, slot] of table.slots) {
      if (slot.kind === 'stored' && slot.expiresAt > now) live.push([key, slot]);
    }
    return live;
  };

  const invalidateIf = (predicate: (key: MemoKey, result: Result<A, E>) => boolean): void => {
    const matches = liveEntries(readClock(clock)).filter(([key, slot]) =>
      predicate(key, slot.result),
    );
    const removed: MemoKey[] = [];
    for (const [key, slot] of matches) {
      if (table.slots.get(key) === slot) {
        table.remove(key);
        removed.push(key);
      }
    }
    forget(removed);
  };

  const peek = (key?: MemoKey): Result<A, E> | undefined => {
    const checked = checkKey(key);
    if (table.slots.get(checked)?.kind !== 'stored') return undefined;
    const now = readClock(clock);
    const current = table.slots.get(checked);
    return current?.kind === 'stored' && current.expiresAt > now ? current.result : undefined;
  };

  const has = (key?: MemoKey): boolean => peek(key) !== undefined;

  const set = (key: MemoKey, value: A): void => {
    const checked = checkKey(key);
    const reading = readClock(clock);
    const wall = store === undefined ? 0 : clock.now();
    const result = ok(value);
    const ms = typeof ttl === 'function' ? ttl(result, checked) : ttl;
    if (!(ms > 0)) {
      drop(checked);
      return;
    }
    table.outdate(checked);
    table.put(checked, { kind: 'stored', result, expiresAt: reading + ms });
    store?.write({ key: checked, result, now: wall, ms, member: true });
  };

  const size = (): number => {
    const at = settleSync(() => readClock(clock));
    let count = 0;
    for (const slot of table.slots.values()) {
      if (slot.kind !== 'stored') continue;
      const live =
        at.kind === 'ok' ? slot.expiresAt > at.value : slot.expiresAt === Number.POSITIVE_INFINITY;
      if (live) count += 1;
    }
    return count;
  };

  const handle = Object.assign(call, {
    invalidate,
    invalidateIf,
    invalidateAll,
    refresh,
    peek,
    set,
    has,
    size: 0,
  });
  return Object.defineProperty(handle, 'size', { get: size });
}
