import { ok, settle, settleSync } from '@better-effect/core';
import type { Clock, Result } from '@better-effect/core';
import { deliver } from './memo-call.ts';
import type { MemoPersistOptions } from './memo-persist.ts';
import { readClock } from './memo-slots.ts';
import type { Done, Load, SlotTable, StoredSlot } from './memo-slots.ts';
import type { StoreQueue } from './memo-store-queue.ts';
import type { BaseMemoOptions, MemoKey } from './memo.ts';

export interface Reading {
  readonly reading: number;
  readonly wall: number;
}

export interface Consulted<A, E> extends Reading {
  readonly result?: Done<A, E>;
  readonly ms: number;
  readonly settled: Result<A, E>;
}

const UNREAD: Reading = Object.freeze({ reading: 0, wall: 0 });

export interface Consulting<A, E> {
  readonly readBoth: () => ReturnType<typeof settleSync<Reading>>;
  readonly consult: (outcome: Result<A, E>, key: MemoKey) => Promise<Consulted<A, E>>;
}

export function consulting<A, E>(
  clock: Clock,
  ttl: NonNullable<BaseMemoOptions<A, E>['ttl']>,
  persist: MemoPersistOptions<A, E> | undefined,
): Consulting<A, E> {
  const readBoth = () =>
    settleSync((): Reading => ({
      reading: readClock(clock),
      wall: persist === undefined ? 0 : clock.now(),
    }));

  const consult = async (outcome: Result<A, E>, key: MemoKey): Promise<Consulted<A, E>> => {
    if (outcome.kind !== 'ok' && outcome.kind !== 'failure') {
      return { ...UNREAD, ms: 0, settled: outcome };
    }
    const at = readBoth();
    if (at.kind !== 'ok') return { ...UNREAD, ms: 0, settled: at };
    const result = deliver(outcome);
    if (typeof ttl !== 'function') return { ...at.value, result, ms: ttl, settled: outcome };
    const asked = await settle<number, never, object>(
      async () => await Promise.resolve(ok(ttl(result, key))),
    )({});
    const verdict = asked.kind === 'ok' ? asked.value : asked;
    return verdict.kind === 'ok'
      ? { ...at.value, result, ms: verdict.value, settled: outcome }
      : { ...at.value, result, ms: 0, settled: verdict };
  };

  return { readBoth, consult };
}

function entryFrom<A, E>({ result, reading, ms }: Consulted<A, E>): StoredSlot<A, E> | undefined {
  return result !== undefined && ms > 0
    ? { kind: 'stored', result, expiresAt: reading + ms }
    : undefined;
}

export function committing<A, E>(
  table: SlotTable<A, E>,
  store: StoreQueue<A, E> | undefined,
  persist: MemoPersistOptions<A, E> | undefined,
): (load: Load<A, E>, consulted: Consulted<A, E>) => Promise<void> | undefined {
  const commitRefresh = (
    { key }: Load<A, E>,
    consulted: Consulted<A, E>,
  ): Promise<void> | undefined => {
    const { kind } = consulted.settled;
    if (kind !== 'ok' && kind !== 'failure') return undefined;
    const slot = entryFrom(consulted);
    table.settleRefresh(key, slot);
    if (store === undefined) return undefined;
    const unwritable = slot?.result.kind === 'failure' && persist?.failure === undefined;
    if (slot === undefined || unwritable) {
      store.remove([key]);
      return undefined;
    }
    const { wall: now, ms } = consulted;
    return store.written({ key, result: slot.result, now, ms, member: true });
  };

  const commitCall = (
    { key, kind }: Load<A, E>,
    consulted: Consulted<A, E>,
  ): Promise<void> | undefined => {
    const slot = entryFrom(consulted);
    if (slot === undefined) {
      if (kind === 'shared') table.slots.delete(key);
      return undefined;
    }
    table.put(key, slot);
    const { wall: now, ms } = consulted;
    return store?.written({ key, result: slot.result, now, ms, member: false });
  };

  return (load, consulted): Promise<void> | undefined =>
    (load.kind === 'refresh' ? commitRefresh : commitCall)(load, consulted);
}
