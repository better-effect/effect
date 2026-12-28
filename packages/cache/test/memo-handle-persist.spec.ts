import { NamedError } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { afterEach, describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import type { KeyValueStore, StoredEntry } from '../src/index.ts';
import { MINUTE, id } from './support/memo-fixtures.ts';
import { call, deferred, failWith, flush, loader, succeed } from './support/ops.ts';
import {
  ADA,
  GRACE,
  USER_KEY,
  failingStore,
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
import type { SetArgs, User } from './support/stores.ts';

const TTL_MS = 5000;
const SHORT_TTL_MS = 10;
const LOAD_MS = 100;
const SECOND_KEY = storeKey('users', '2');
const THIRD_KEY = storeKey('users', '3');
const FOURTH_KEY = storeKey('users', '4');
const FIFTH_KEY = storeKey('users', '5');

class AbsentUser extends NamedError('AbsentUser')<{ readonly id: string }> {}

const absentUserSchema = schemaOf((value) =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    ? new AbsentUser({ id: value.id })
    : undefined,
);

function loaded(key: string): User {
  return { id: key, name: `loaded ${key}` };
}

function users(wait = 0) {
  return loader<string, User, never>((key) => succeed(loaded(key), wait));
}

function entryOf(value: User, expiresAt: number | null = null): StoredEntry {
  return { kind: 'ok', value, expiresAt };
}

function seededMap(...rows: readonly (readonly [string, User])[]): Map<string, StoredEntry> {
  return new Map(rows.map(([key, value]) => [key, entryOf(value)]));
}

function ok<A>(value: A) {
  return { kind: 'ok', value };
}

describe('cache/memo handle persist', () => {
  afterEach(stopWatching);

  it('[MHD-21] invalidate deletes the store key and no later call gets the old value', async () => {
    const gate = deferred<undefined>();
    const recorded = gatedStore({ delete: gate.promise }, seededMap([USER_KEY, ADA]));
    const source = users();
    const m = memo(source.factory, { key: id, persist: persistIn(recorded) });
    expect(await call(m('1'))).toStrictEqual(ok(ADA));
    m.invalidate('1');
    m.invalidate('2');
    const next = call(m('1'));
    await flush();
    expect(m.peek('1')).toStrictEqual(ok(loaded('1')));
    expect(source.loads).toStrictEqual(['1']);
    gate.resolve(undefined);
    expect(await next).toStrictEqual(ok(loaded('1')));
    expect(recorded.deletes).toStrictEqual([USER_KEY, SECOND_KEY]);
    expect([...recorded.map]).toStrictEqual([[USER_KEY, entryOf(loaded('1'))]]);
  });

  it('[MHD-22] invalidate during an open store write leaves the store without the entry', async () => {
    const gate = deferred<undefined>();
    const recorded = gatedStore({ set: gate.promise });
    const m = memo(users().factory, { key: id, persist: persistIn(recorded) });
    const first = call(m('1'));
    await flush();
    m.invalidate('1');
    gate.resolve(undefined);
    await first;
    await flush();
    expect([...recorded.map]).toStrictEqual([]);
  });

  it('[MHD-23] invalidateIf deletes the store keys of the removed entries only', async () => {
    const recorded = recordingStore(seededMap([THIRD_KEY, GRACE]));
    const m = memo(users().factory, { key: id, persist: persistIn(recorded) });
    await call(m('1'));
    await call(m('2'));
    m.invalidateIf((key) => key !== '2');
    await flush();
    expect(recorded.deletes).toStrictEqual([USER_KEY]);
    expect([...recorded.map.keys()]).toStrictEqual([THIRD_KEY, SECOND_KEY]);
  });

  it('[MHD-24] set writes the value with the expiry of the memory entry', async () => {
    const clock = fakeClock();
    const recorded = recordingStore();
    const options = { key: id, ttl: TTL_MS, clock, persist: persistIn(recorded) };
    const m = memo(users().factory, options);
    m.set('1', GRACE);
    await flush();
    expect(recorded.map.get(USER_KEY)).toStrictEqual(entryOf(GRACE, clock.now() + TTL_MS));
    const second = memo(mustNotLoad().factory, options);
    expect(await call(second('1'))).toStrictEqual(ok(GRACE));
  });

  it('[MHD-25] refresh runs the loader, does not read the store and writes the outcome', async () => {
    const recorded = recordingStore(seededMap([USER_KEY, ADA]));
    const source = users();
    const m = memo(source.factory, { key: id, persist: persistIn(recorded) });
    expect(await call(m.refresh('1'))).toStrictEqual(ok(loaded('1')));
    expect([source.loads, recorded.gets]).toStrictEqual([['1'], []]);
    expect([...recorded.map]).toStrictEqual([[USER_KEY, entryOf(loaded('1'))]]);
  });

  it('[MHD-26] the store key is deleted when set or refresh keeps nothing', async () => {
    for (const how of ['set', 'refresh', 'failure with no validator'] as const) {
      const recorded = recordingStore(seededMap([USER_KEY, ADA]));
      const source = loader<string, User, AbsentUser>((key) =>
        how === 'refresh' ? succeed(loaded(key)) : failWith(new AbsentUser({ id: key })),
      );
      const m = memo(source.factory, {
        key: id,
        ttl: how === 'failure with no validator' ? TTL_MS : 0,
        persist: persistIn(recorded),
      });
      if (how === 'set') m.set('1', GRACE);
      else await call(m.refresh('1'));
      await flush();
      expect([recorded.deletes, [...recorded.map]]).toStrictEqual([[USER_KEY], []]);
    }
  });

  it('[MHD-27] a delete that fails does not reach the caller and the old value stays away', async () => {
    for (const mode of ['delete-throws', 'delete-rejects'] as const) {
      for (const how of ['invalidate', 'invalidateAll'] as const) {
        const watch = watchUnhandled();
        const recorded = failingStore(mode, seededMap([USER_KEY, ADA]));
        const source = users();
        const m = memo(source.factory, { key: id, capacity: 1, persist: persistIn(recorded) });
        expect(await call(m('1'))).toStrictEqual(ok(ADA));
        if (how === 'invalidate') m.invalidate('1');
        else m.invalidateAll();
        await flush();
        expect(await call(m('1'))).toStrictEqual(ok(loaded('1')));
        expect([source.loads, recorded.gets]).toStrictEqual([['1'], [USER_KEY]]);
        expect(watch.seen).toStrictEqual([]);
        await call(m('2'));
        expect(await call(m('1'))).toStrictEqual(ok(loaded('1')));
        expect(source.loads).toStrictEqual(['1', '2']);
        expect(recorded.gets).toStrictEqual([USER_KEY, SECOND_KEY, USER_KEY]);
      }
    }
  });

  it('[MHD-28] peek, has and size read memory only', () => {
    const recorded = recordingStore(seededMap([USER_KEY, ADA]));
    const m = memo(users().factory, { key: id, persist: persistIn(recorded) });
    expect([m.peek('1'), m.has('1'), m.size]).toStrictEqual([undefined, false, 0]);
    expect([recorded.gets, recorded.sets, recorded.deletes]).toStrictEqual([[], [], []]);
  });

  it('[MHD-29] invalidateAll deletes the key of each held entry and no other', async () => {
    const clock = fakeClock();
    const gate = deferred<undefined>();
    const recorded = gatedStore({ delete: gate.promise }, seededMap([FIFTH_KEY, GRACE]));
    const source = loader<string, User, never>((key) =>
      succeed(loaded(key), key === '3' ? LOAD_MS : 0),
    );
    const m = memo(source.factory, {
      key: id,
      capacity: 3,
      ttl: (_result, key) => (key === '2' ? SHORT_TTL_MS : MINUTE),
      clock,
      persist: persistIn(recorded),
    });
    for (const key of ['4', '1', '2']) await call(m(key), { clock });
    const slow = call(m('3'), { clock });
    await flush();
    await clock.advance(SHORT_TTL_MS);
    m.invalidateAll();
    expect(m.size).toBe(0);
    expect(recorded.deletes.toSorted()).toStrictEqual([USER_KEY, SECOND_KEY, THIRD_KEY]);
    const again = call(m('1'), { clock });
    await flush();
    expect(source.loads).toStrictEqual(['4', '1', '2', '3', '1']);
    gate.resolve(undefined);
    await again;
    await clock.advance(LOAD_MS);
    await slow;
    await call(m('2'), { clock });
    const third = call(m('3'), { clock });
    await flush();
    await clock.advance(LOAD_MS);
    await third;
    expect(await call(m('4'), { clock })).toStrictEqual(ok(loaded('4')));
    expect(await call(m('5'), { clock })).toStrictEqual(ok(GRACE));
    expect(source.loads).toStrictEqual(['4', '1', '2', '3', '1', '2', '3']);
    expect(recorded.deletes).not.toContain(FOURTH_KEY);
    expect(recorded.deletes).toHaveLength(3);
  });

  it('[MHD-30] refresh writes a failure that has a validator', async () => {
    const recorded = recordingStore(seededMap([USER_KEY, ADA]));
    const source = loader<string, User, AbsentUser>((key) => failWith(new AbsentUser({ id: key })));
    const m = memo(source.factory, {
      key: id,
      persist: { ...persistIn(recorded), failure: absentUserSchema, value: userSchema },
    });
    await call(m.refresh('1'));
    await flush();
    expect(recorded.map.get(USER_KEY)?.kind).toBe('failure');
    expect([recorded.deletes, recorded.gets]).toStrictEqual([[], []]);
  });

  it('[MHD-31] a value read from the store does not enter memory after invalidate or set', async () => {
    for (const inFlight of ['share', 'separate'] as const) {
      for (const how of ['invalidate', 'set'] as const) {
        const gate = deferred<undefined>();
        const recorded = gatedStore(
          { get: gate.promise, readFirst: true },
          seededMap([USER_KEY, ADA]),
        );
        const m = memo(mustNotLoad().factory, {
          key: id,
          inFlight,
          persist: persistIn(recorded),
        });
        const older = call(m('1'));
        await flush();
        if (how === 'invalidate') m.invalidate('1');
        else m.set('1', GRACE);
        gate.resolve(undefined);
        expect(await older).toStrictEqual(ok(ADA));
        expect(m.peek('1')).toStrictEqual(how === 'set' ? ok(GRACE) : undefined);
      }
    }
  });

  it('[MHD-36] a failed store step of a member is not followed by a read of the old value', async () => {
    for (const mode of ['set-throws', 'set-rejects'] as const) {
      for (const how of ['set', 'refresh'] as const) {
        const watch = watchUnhandled();
        const recorded = failingStore(mode, seededMap([USER_KEY, ADA]));
        const source = users();
        const m = memo(source.factory, { key: id, capacity: 1, persist: persistIn(recorded) });
        if (how === 'set') m.set('1', GRACE);
        else await call(m.refresh('1'));
        await flush();
        await call(m('2'));
        expect(await call(m('1'))).toStrictEqual(ok(loaded('1')));
        expect(source.loads).toStrictEqual(how === 'set' ? ['2', '1'] : ['1', '2', '1']);
        expect(recorded.gets).toStrictEqual([SECOND_KEY]);
        expect(watch.seen).toStrictEqual([]);
      }
    }
    for (const mode of ['delete-throws', 'delete-rejects'] as const) {
      const watch = watchUnhandled();
      const recorded = failingStore(mode, seededMap([USER_KEY, ADA]));
      const source = users();
      const m = memo(source.factory, { key: id, persist: persistIn(recorded) });
      expect(await call(m('1'))).toStrictEqual(ok(ADA));
      m.invalidateIf(() => true);
      await flush();
      expect(await call(m('1'))).toStrictEqual(ok(loaded('1')));
      expect([source.loads, recorded.gets]).toStrictEqual([['1'], [USER_KEY]]);
      expect(watch.seen).toStrictEqual([]);
    }
  });

  it('[MHD-37] the memo remembers at most capacity failed keys and forgets the oldest', async () => {
    const recorded = failingStore('delete-throws', seededMap([USER_KEY, ADA], [SECOND_KEY, GRACE]));
    const source = users();
    const m = memo(source.factory, { key: id, capacity: 1, persist: persistIn(recorded) });
    m.invalidate('1');
    await flush();
    m.invalidate('2');
    await flush();
    expect(await call(m('2'))).toStrictEqual(ok(loaded('2')));
    expect(await call(m('1'))).toStrictEqual(ok(ADA));
    expect([source.loads, recorded.gets]).toStrictEqual([['2'], [USER_KEY]]);
  });

  it('[MHD-38] a store method that calls set during a batch leaves the later write in both tiers', async () => {
    const fresh: User = { id: '2', name: 'fresh' };
    for (const how of ['invalidateAll', 'invalidateIf'] as const) {
      const recorded = recordingStore();
      const events: string[] = [];
      const target: { react: () => void } = { react: () => undefined };
      const store: KeyValueStore<StoredEntry> = {
        get: recorded.store.get,
        set: (...args: SetArgs) => {
          events.push(`set ${args[0]}`);
          return recorded.store.set(...args);
        },
        delete: (key) => {
          events.push(`delete ${key}`);
          if (key === USER_KEY) target.react();
          return recorded.store.delete(key);
        },
      };
      const persist = { store, namespace: 'users', value: userSchema };
      const m = memo(users().factory, { key: id, persist });
      await call(m('1'));
      await call(m('2'));
      events.length = 0;
      target.react = () => {
        m.set('2', fresh);
      };
      if (how === 'invalidateAll') m.invalidateAll();
      else m.invalidateIf(() => true);
      await flush();
      expect(events).toStrictEqual([
        `delete ${USER_KEY}`,
        `delete ${SECOND_KEY}`,
        `set ${SECOND_KEY}`,
      ]);
      expect(m.peek('2')).toStrictEqual(ok(fresh));
      const second = memo(mustNotLoad().factory, { key: id, persist });
      expect(await call(second('2'))).toStrictEqual(ok(fresh));
    }
  });

  it('[MHD-40] a store read that began before a refresh stored stays out of memory', async () => {
    const rows = [
      { inFlight: 'separate', live: false, kept: true },
      { inFlight: 'separate', live: false, kept: false },
      { inFlight: 'share', live: true, kept: false },
    ] as const;
    for (const { inFlight, live, kept } of rows) {
      const clock = fakeClock();
      const gate = deferred<undefined>();
      const recorded = gatedStore({ get: gate.promise, readFirst: true });
      if (!live) recorded.map.set(USER_KEY, entryOf(ADA));
      const source = loader<string, User, never>((_key, n) =>
        succeed(GRACE, n === 1 ? LOAD_MS : 0),
      );
      const m = memo(source.factory, {
        key: id,
        inFlight,
        clock,
        ttl: (result) => {
          if (result.kind === 'ok' && result.value.name === ADA.name) return SHORT_TTL_MS;
          return kept ? MINUTE : 0;
        },
        persist: persistIn(recorded),
      });
      if (live) m.set('1', ADA);
      const refreshed = call(m.refresh('1'), { clock });
      await flush();
      await clock.advance(SHORT_TTL_MS);
      if (live) recorded.map.set(USER_KEY, entryOf(ADA));
      const older = call(m('1'), { clock });
      await flush();
      await clock.advance(LOAD_MS);
      expect(await refreshed).toStrictEqual(ok(GRACE));
      gate.resolve(undefined);
      expect(await older).toStrictEqual(ok(ADA));
      expect(m.peek('1')).toStrictEqual(kept ? ok(GRACE) : undefined);
      expect(await call(m('1'), { clock })).toStrictEqual(ok(GRACE));
      expect(source.loads).toHaveLength(kept ? 1 : 2);
    }
  });
});
