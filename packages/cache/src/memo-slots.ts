import { ok, panic, settle, settleSync } from '@better-effect/core';
import type { Clock, Err, Ok, Result } from '@better-effect/core';
import { deliver } from './memo-call.ts';
import type { MemoPersistOptions } from './memo-persist.ts';
import type { StoreQueue } from './memo-store-queue.ts';
import type { BaseMemoOptions, MemoKey } from './memo.ts';

export type Done<A, E> = Ok<A> | Err<E>;

export interface Load<A, E> {
  readonly key: MemoKey;
  readonly kind: 'shared' | 'separate' | 'refresh';
  stop: (reason: unknown) => void;
  waiters: number;
  cancelled: boolean;
  reason?: unknown;
  outdated: boolean;
  reading: boolean;
  staleRead: boolean;
  slot?: Slot<A, E>;
}

export interface PendingSlot<A, E> {
  readonly kind: 'pending';
  readonly load: Load<A, E>;
  readonly settled: Promise<Done<A, E>>;
}

export interface StoredSlot<A, E> {
  readonly kind: 'stored';
  readonly result: Done<A, E>;
  readonly expiresAt: number;
}

export type Slot<A, E> = PendingSlot<A, E> | StoredSlot<A, E>;

interface Abandoned {
  readonly kind: 'aborted';
  readonly reason: unknown;
}

const IGNORE_STOP = (): void => undefined;

export function newLoad<A, E>(key: MemoKey, kind: Load<A, E>['kind']): Load<A, E> {
  return {
    key,
    kind,
    stop: IGNORE_STOP,
    waiters: 0,
    cancelled: false,
    outdated: false,
    reading: false,
    staleRead: false,
  };
}

export function isCancelled<A, E>(load: Load<A, E>): boolean {
  return load.cancelled;
}

export function readClock(clock: Clock): number {
  return clock.monotonic?.() ?? clock.now();
}

export interface SlotTable<A, E> {
  readonly slots: Map<MemoKey, Slot<A, E>>;
  readonly refreshing: Map<MemoKey, PendingSlot<A, E>>;
  readonly put: (key: MemoKey, slot: Slot<A, E>) => void;
  readonly putRead: (load: Load<A, E>, slot: StoredSlot<A, E>) => void;
  readonly track: (load: Load<A, E>) => void;
  readonly untrack: (load: Load<A, E>) => void;
  readonly isCurrent: (load: Load<A, E>) => boolean;
  readonly outdate: (key: MemoKey) => void;
  readonly remove: (key: MemoKey) => void;
  readonly removeAll: () => readonly MemoKey[];
  readonly settleRefresh: (key: MemoKey, slot: StoredSlot<A, E> | undefined) => void;
  readonly join: (
    pending: PendingSlot<A, E>,
    signal: AbortSignal | undefined,
  ) => Promise<Done<A, E>>;
}

export function slotTable<A, E>(capacity: number): SlotTable<A, E> {
  const slots = new Map<MemoKey, Slot<A, E>>();
  const refreshing = new Map<MemoKey, PendingSlot<A, E>>();
  const open = new Map<MemoKey, Set<Load<A, E>>>();

  const put = (key: MemoKey, slot: Slot<A, E>): void => {
    slots.delete(key);
    slots.set(key, slot);
    while (slots.size > capacity) {
      for (const oldest of slots.keys()) {
        slots.delete(oldest);
        break;
      }
    }
  };

  const track = (load: Load<A, E>): void => {
    const loads = open.get(load.key) ?? new Set<Load<A, E>>();
    loads.add(load);
    open.set(load.key, loads);
  };

  const untrack = (load: Load<A, E>): void => {
    const loads = open.get(load.key);
    loads?.delete(load);
    if (loads?.size === 0) open.delete(load.key);
  };

  const isCurrent = (load: Load<A, E>): boolean => {
    if (load.outdated) return false;
    if (load.kind !== 'shared') return true;
    const held = slots.get(load.key);
    return held === load.slot || (load.cancelled && held === undefined);
  };

  const putRead = (load: Load<A, E>, slot: StoredSlot<A, E>): void => {
    if (isCurrent(load) && !load.staleRead) put(load.key, slot);
  };

  const outdate = (key: MemoKey): void => {
    for (const load of open.get(key) ?? []) load.outdated = true;
    refreshing.delete(key);
    if (slots.get(key)?.kind === 'pending') slots.delete(key);
  };

  const remove = (key: MemoKey): void => {
    outdate(key);
    slots.delete(key);
  };

  const removeAll = (): readonly MemoKey[] => {
    const held = [...new Set([...slots.keys(), ...refreshing.keys()])];
    for (const loads of open.values()) {
      for (const load of loads) load.outdated = true;
    }
    slots.clear();
    refreshing.clear();
    return held;
  };

  const settleRefresh = (key: MemoKey, slot: StoredSlot<A, E> | undefined): void => {
    refreshing.delete(key);
    for (const load of open.get(key) ?? []) {
      if (load.reading) load.staleRead = true;
    }
    if (slot === undefined) slots.delete(key);
    else put(key, slot);
  };

  const abandon = (load: Load<A, E>, signal: AbortSignal): void => {
    load.waiters -= 1;
    if (load.waiters > 0) return;
    load.cancelled = true;
    load.reason = signal.reason;
    if (load.kind !== 'shared') load.outdated = true;
    if (load.slot !== undefined) {
      if (slots.get(load.key) === load.slot) slots.delete(load.key);
      if (refreshing.get(load.key) === load.slot) refreshing.delete(load.key);
    }
    load.stop(signal.reason);
  };

  const waitFor = async (
    { load, settled }: PendingSlot<A, E>,
    signal: AbortSignal,
  ): Promise<Done<A, E>> => {
    let onAbort: () => void = () => undefined;
    const gone = new Promise<Abandoned>((resolve) => {
      onAbort = (): void => {
        abandon(load, signal);
        resolve({ kind: 'aborted', reason: signal.reason });
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const winner = await Promise.race([settled, gone]);
      return winner.kind === 'aborted' ? panic(winner.reason) : winner;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };

  const join = async (
    pending: PendingSlot<A, E>,
    signal: AbortSignal | undefined,
  ): Promise<Done<A, E>> => {
    pending.load.waiters += 1;
    return signal === undefined ? await pending.settled : await waitFor(pending, signal);
  };

  return {
    slots,
    refreshing,
    put,
    putRead,
    track,
    untrack,
    isCurrent,
    outdate,
    remove,
    removeAll,
    settleRefresh,
    join,
  };
}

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
