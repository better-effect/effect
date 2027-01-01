import { getEventListeners } from 'node:events';
import type { Op, Result, RunContext } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { afterEach, describe, expect, it } from '@rstest/core';
import { observe } from '../../kernel/test/support/probes.ts';
import { memo } from '../src/index.ts';
import type { MemoPersistOptions, StoredEntry } from '../src/index.ts';
import { always, blow, call, deferred, flush, loader, succeed } from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import {
  ADA,
  GRACE,
  USER_KEY as KEY,
  asyncStore,
  gatedStore,
  mustNotLoad,
  persistIn,
  recordingStore,
  schemaOf,
  stopWatching,
  storeKey,
  userSchema,
  watchUnhandled,
} from './support/stores.ts';
import type { RecordingStore, User } from './support/stores.ts';

const TTL_MS = 5000;
const STORED_MS = 100;
const LONG_TTL_MS = 60_000;
const TEN_YEARS_MS = 10 * 365 * 24 * 60 * 60 * 1000;
const LEFT = { kind: 'aborted', reason: 'left' };
const textSchema = schemaOf((value) => (typeof value === 'string' ? value : undefined));

function users(step = succeed(ADA)) {
  return loader<string, User, never>(always(step));
}

function seeded(entry: StoredEntry): RecordingStore {
  return recordingStore(new Map([[KEY, entry]]));
}

function watched(target: Op<User>, signals: AbortSignal[]): Op<User> {
  return async (deps: object, ctx?: RunContext): Promise<Result<User, never>> => {
    if (ctx?.signal !== undefined) signals.push(ctx.signal);
    return await target(deps, ctx);
  };
}

function expectNoAbortListener(signals: readonly AbortSignal[]): void {
  expect(signals).toHaveLength(1);
  for (const signal of signals) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
}

describe('cache/memo-persist', () => {
  afterEach(stopWatching);

  it('[B-PersistedCache-misc01-01] a load writes its value to the store with its expiry and ttl', async () => {
    const clock = fakeClock();
    const source = users();
    const recorded = recordingStore();
    const memoized = memo(source.factory, { ttl: TTL_MS, clock, persist: persistIn(recorded) });
    const entry = { kind: 'ok', value: ADA, expiresAt: clock.now() + TTL_MS };
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
    expect(source.loads).toStrictEqual(['1']);
    expect([...recorded.map]).toStrictEqual([['["users","string","1"]', entry]]);
    expect(recorded.sets).toHaveLength(1);
    expect(recorded.sets[0]).toHaveLength(3);
    expect(recorded.sets[0]).toStrictEqual([KEY, entry, TTL_MS]);
  });

  it('[MPR-01] a load without a ttl writes an entry that never expires and passes no ttl', async () => {
    const source = users();
    const recorded = recordingStore();
    const memoized = memo(source.factory, { persist: persistIn(recorded) });
    expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual({
      kind: 'ok',
      value: ADA,
    });
    const entry = { kind: 'ok', value: ADA, expiresAt: null };
    expect([...recorded.map]).toStrictEqual([[KEY, entry]]);
    expect(recorded.sets).toHaveLength(1);
    expect(recorded.sets[0]).toHaveLength(2);
    expect(recorded.sets[0]).toStrictEqual([KEY, entry]);
  });

  it('[MPR-02] a second memo serves the stored value without a load or a ttl call', async () => {
    const clock = fakeClock();
    const source = mustNotLoad();
    const recorded = seeded({ kind: 'ok', value: ADA, expiresAt: clock.now() + TTL_MS });
    let asked = 0;
    const memoized = memo(source.factory, {
      ttl: () => {
        asked += 1;
        return TTL_MS;
      },
      clock,
      persist: persistIn(recorded),
    });
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
    expect(source.loads).toStrictEqual([]);
    expect(recorded.gets).toStrictEqual([KEY]);
    expect(asked).toBe(0);
    expect(recorded.sets).toStrictEqual([]);
  });

  it('[MPR-03] a store hit keeps the stored expiry, and the store is read again after it', async () => {
    const clock = fakeClock();
    const source = users(succeed(GRACE));
    const recorded = seeded({ kind: 'ok', value: ADA, expiresAt: clock.now() + STORED_MS });
    const memoized = memo(source.factory, {
      ttl: LONG_TTL_MS,
      clock,
      persist: persistIn(recorded),
    });
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
    expect(source.loads).toStrictEqual([]);
    await clock.advance(STORED_MS + 1);
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: GRACE });
    expect(recorded.gets).toStrictEqual([KEY, KEY]);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.map.get(KEY)).toStrictEqual({
      kind: 'ok',
      value: GRACE,
      expiresAt: clock.now() + LONG_TTL_MS,
    });
  });

  it('[MPR-04] three runs that start together share one read, one load and one write', async () => {
    const clock = fakeClock();
    const source = users();
    const recorded = asyncStore();
    const memoized = memo(source.factory, { persist: persistIn(recorded) });
    const runs = [1, 2, 3].map(async () => await call(memoized('1'), { clock }));
    const ok = { kind: 'ok', value: ADA };
    expect(await Promise.all(runs)).toStrictEqual([ok, ok, ok]);
    expect(recorded.gets).toStrictEqual([KEY]);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.sets).toHaveLength(1);
  });

  it('[MPR-05] three separate runs that start together read the store three times', async () => {
    const clock = fakeClock();
    const source = users();
    const recorded = asyncStore();
    const memoized = memo(source.factory, { inFlight: 'separate', persist: persistIn(recorded) });
    const runs = [1, 2, 3].map(async () => await call(memoized('1'), { clock }));
    const ok = { kind: 'ok', value: ADA };
    expect(await Promise.all(runs)).toStrictEqual([ok, ok, ok]);
    expect(recorded.gets).toStrictEqual([KEY, KEY, KEY]);
  });

  it.each([
    ['namespace a, key bc', 'a', 'bc', 'first'],
    ['namespace ab, key c', 'ab', 'c', 'second'],
    ['namespace a, key b:c', 'a', 'b:c', 'third'],
    ['namespace a:b, key c', 'a:b', 'c', 'fourth'],
    ['namespace n, the number 1', 'n', 1, 'number'],
    ['namespace n, the string 1', 'n', '1', 'string'],
  ] as const)(
    '[B-Persistence-misc01-01] %s reads its own stored value',
    async (_label, namespace, key, own) => {
      const map = new Map<string, StoredEntry>(
        (
          [
            ['a', 'bc', 'first'],
            ['ab', 'c', 'second'],
            ['a', 'b:c', 'third'],
            ['a:b', 'c', 'fourth'],
            ['n', 1, 'number'],
            ['n', '1', 'string'],
          ] as const
        ).map(([space, at, value]) => [
          storeKey(space, at),
          { kind: 'ok', value, expiresAt: null },
        ]),
      );
      const source = loader<string | number, string, never>(
        always(blow(new Error('the loader ran'))),
      );
      const memoized = memo(source.factory, {
        persist: { store: recordingStore(map).store, namespace, value: textSchema },
      });
      expect(await call(memoized(key), { clock: fakeClock() })).toStrictEqual({
        kind: 'ok',
        value: own,
      });
      expect(source.loads).toStrictEqual([]);
    },
  );

  it('[MPR-06] a stored entry that expires now is loaded again and replaced', async () => {
    const clock = fakeClock();
    const source = users(succeed(GRACE));
    const recorded = seeded({ kind: 'ok', value: ADA, expiresAt: clock.now() });
    const memoized = memo(source.factory, { ttl: TTL_MS, clock, persist: persistIn(recorded) });
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: GRACE });
    expect(source.loads).toStrictEqual(['1']);
    expect([...recorded.map]).toStrictEqual([
      [KEY, { kind: 'ok', value: GRACE, expiresAt: clock.now() + TTL_MS }],
    ]);
  });

  it('[MPR-07] a stored entry with no expiry is served ten years later', async () => {
    const clock = fakeClock();
    const source = mustNotLoad();
    const recorded = seeded({ kind: 'ok', value: ADA, expiresAt: null });
    const memoized = memo(source.factory, { clock, persist: persistIn(recorded) });
    await clock.advance(TEN_YEARS_MS);
    expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
    expect(source.loads).toStrictEqual([]);
  });

  it.each([
    [
      'options.persist is replaced',
      (options: { persist: MemoPersistOptions<User, never> }, other: RecordingStore): void => {
        Reflect.set(options, 'persist', persistIn(other));
      },
    ],
    [
      'options.persist.namespace is set',
      (options: { persist: MemoPersistOptions<User, never> }): void => {
        Reflect.set(options.persist, 'namespace', 'b');
      },
    ],
  ] as const)(
    '[MPR-17] the persist options are read at the memo call: %s',
    async (_label, change) => {
      const source = users();
      const first = recordingStore();
      const other = recordingStore();
      const options = {
        persist: { store: first.store, namespace: 'a', value: userSchema },
      };
      const memoized = memo(source.factory, options);
      change(options, other);
      expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual({
        kind: 'ok',
        value: ADA,
      });
      expect([...first.map.keys()]).toStrictEqual([storeKey('a', '1')]);
      expect([...other.map]).toStrictEqual([]);
    },
  );

  it('[MPR-18] the entry has exactly its runtime keys [regression]', async () => {
    const entry = await import('../src/index.ts');
    expect(Object.keys(entry).toSorted()).toStrictEqual([
      'DEFAULT_BATCH_WINDOW',
      'DEFAULT_MAX_BATCH',
      'DEFAULT_MEMO_CAPACITY',
      'DEFAULT_MEMO_IN_FLIGHT',
      'batch',
      'memo',
    ]);
  });

  it('[MPR-19] callers that all leave during the store read start no load and write nothing', async () => {
    const unhandled = watchUnhandled();
    const clock = fakeClock();
    const gate = deferred<undefined>();
    const recorded = gatedStore({ get: gate.promise });
    const source = users();
    const memoized = memo(source.factory, { persist: persistIn(recorded) });
    const callers = [start(memoized('1'), { clock }), start(memoized('1'), { clock })];
    await flush();
    expect(recorded.gets).toStrictEqual([KEY]);
    for (const caller of callers) caller.abort('left');
    await flush();
    gate.resolve(undefined);
    expect(await Promise.all(callers.map(async ({ done }) => await done))).toStrictEqual([
      LEFT,
      LEFT,
    ]);
    await flush();
    unhandled.stop();
    expect(source.loads).toStrictEqual([]);
    expect(recorded.sets).toStrictEqual([]);
    expect(unhandled.seen).toStrictEqual([]);
  });

  it('[MPR-20] a caller that comes after every caller left reads the store again', async () => {
    const clock = fakeClock();
    const gate = deferred<undefined>();
    const recorded = gatedStore({ get: gate.promise });
    const source = users();
    const memoized = memo(source.factory, { persist: persistIn(recorded) });
    const callers = [start(memoized('1'), { clock }), start(memoized('1'), { clock })];
    await flush();
    for (const caller of callers) caller.abort('left');
    expect(await Promise.all(callers.map(async ({ done }) => await done))).toStrictEqual([
      LEFT,
      LEFT,
    ]);
    const third = call(memoized('1'), { clock });
    gate.resolve(undefined);
    expect(await third).toStrictEqual({ kind: 'ok', value: ADA });
    expect(recorded.gets).toStrictEqual([KEY, KEY]);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.sets).toHaveLength(1);
  });

  it.each(['opens', 'rejects'] as const)(
    '[MPR-21] a separate caller leaves during the store read, and then the read %s',
    async (late) => {
      const unhandled = watchUnhandled();
      const gate = deferred<undefined>();
      const recorded = gatedStore({ get: gate.promise });
      const source = users();
      const memoized = memo(source.factory, { inFlight: 'separate', persist: persistIn(recorded) });
      const signals: AbortSignal[] = [];
      const caller = start(watched(memoized('1'), signals), { clock: fakeClock() });
      await flush();
      expect(recorded.gets).toStrictEqual([KEY]);
      caller.abort('left');
      expect(await caller.done).toStrictEqual(LEFT);
      expectNoAbortListener(signals);
      if (late === 'opens') gate.resolve(undefined);
      else gate.reject(new Error('store down'));
      await flush();
      unhandled.stop();
      expect(source.loads).toStrictEqual([]);
      expect(recorded.sets).toStrictEqual([]);
      expect(unhandled.seen).toStrictEqual([]);
    },
  );

  it.each(['share', 'separate'] as const)(
    '[MPR-22] a caller leaves during the store write while inFlight is %s',
    async (inFlight) => {
      const clock = fakeClock();
      const gate = deferred<undefined>();
      const recorded = gatedStore({ set: gate.promise });
      const source = users();
      const memoized = memo(source.factory, { inFlight, persist: persistIn(recorded) });
      const signals: AbortSignal[] = [];
      const caller = start(watched(memoized('1'), signals), { clock });
      await flush();
      expect(recorded.sets).toHaveLength(1);
      caller.abort('left');
      expect(await caller.done).toStrictEqual(LEFT);
      expectNoAbortListener(signals);
      expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
      expect(source.loads).toStrictEqual(['1']);
      gate.resolve(undefined);
      await flush();
      expect(recorded.map.get(KEY)).toStrictEqual({ kind: 'ok', value: ADA, expiresAt: null });
    },
  );

  it('[MPR-23] a caller that aborts in the tick of a late hit ends aborted', async () => {
    const gate = deferred<undefined>();
    const recorded = gatedStore(
      { get: gate.promise },
      new Map([[KEY, { kind: 'ok', value: ADA, expiresAt: null }]]),
    );
    const source = users();
    const memoized = memo(source.factory, { inFlight: 'separate', persist: persistIn(recorded) });
    const caller = start(memoized('1'), { clock: fakeClock() });
    await flush();
    gate.resolve(undefined);
    caller.abort('left');
    expect(await caller.done).toStrictEqual(LEFT);
    expect(source.loads).toStrictEqual([]);
  });

  it.each(['get', 'set'] as const)(
    '[MPR-267-1] a separate caller leaves after an abort event on its live signal during the store %s',
    async (method) => {
      const gate = deferred<undefined>();
      const gates = method === 'get' ? { get: gate.promise } : { set: gate.promise };
      const recorded = gatedStore(gates);
      const source = users();
      const memoized = memo(source.factory, { inFlight: 'separate', persist: persistIn(recorded) });
      const signals: AbortSignal[] = [];
      const caller = start(watched(memoized('1'), signals), { clock: fakeClock() });
      const seen = observe(caller.done);
      await flush();
      expect(method === 'get' ? recorded.gets : recorded.sets).toHaveLength(1);
      for (const signal of signals) signal.dispatchEvent(new Event('abort'));
      await flush();
      expect(seen()).toStrictEqual({ state: 'pending' });
      caller.abort('left');
      await flush();
      expect(seen()).toStrictEqual({ state: 'resolved', value: LEFT });
      expectNoAbortListener(signals);
      gate.resolve(undefined);
    },
  );
});
