import { NamedError } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { afterEach, describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import type { StandardSchemaLike } from '../src/index.ts';
import { always, blow, call, failWith, flush, loader, succeed, throwNow } from './support/ops.ts';
import type { Step } from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import {
  ADA,
  GRACE,
  USER_KEY,
  asUser,
  asyncSchemaOf,
  dateSchema,
  failingStore,
  mustNotLoad,
  persistIn,
  recordingStore,
  rejectingSchema,
  schemaOf,
  seedRaw,
  stopWatching,
  throwingSchema,
  userSchema,
  watchUnhandled,
} from './support/stores.ts';
import type { RecordingStore, User } from './support/stores.ts';

const TTL_MS = 1000;
const LOAD_MS = 1000;
const ISO = '2026-01-02T03:04:05.000Z';
const OK_GRACE = { kind: 'ok', value: GRACE };
const ENTRY_GRACE = { kind: 'ok', value: GRACE, expiresAt: null };

class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}

const notFoundSchema = schemaOf((value) =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    ? new NotFound({ id: value.id })
    : undefined,
);

function stale(): RecordingStore {
  const recorded = recordingStore();
  seedRaw(recorded.map, USER_KEY, { kind: 'ok', value: { id: 1 }, expiresAt: null });
  return recorded;
}

function graceLoader() {
  return loader<string, User, never>(always(succeed(GRACE)));
}

async function expectReplacedOnMiss(value: StandardSchemaLike<User>): Promise<void> {
  const clock = fakeClock();
  const recorded = stale();
  const source = graceLoader();
  const persist = { store: recorded.store, namespace: 'users', value };
  const first = memo(source.factory, { persist });
  expect(await call(first('1'), { clock })).toStrictEqual(OK_GRACE);
  expect(source.loads).toStrictEqual(['1']);
  expect(recorded.map.get(USER_KEY)).toStrictEqual(ENTRY_GRACE);
  const later = mustNotLoad();
  const second = memo(later.factory, { persist });
  expect(await call(second('1'), { clock })).toStrictEqual(OK_GRACE);
  expect(later.loads).toStrictEqual([]);
}

describe('cache/memo-persist-faults', () => {
  afterEach(stopWatching);

  it('[B-PersistedCache-misc01-02] a stored value with validation issues is a miss that the next load replaces', async () => {
    await expectReplacedOnMiss(userSchema);
  });

  it('[MPR-08] validation issues that come through a promise are a miss too', async () => {
    await expectReplacedOnMiss(asyncSchemaOf(asUser));
  });

  it.each([
    ['throws', throwingSchema()],
    ['rejects', rejectingSchema()],
  ] as const)('[MPR-09] a validator that %s is a miss and not a defect', async (_label, value) => {
    const recorded = stale();
    const source = graceLoader();
    const memoized = memo(source.factory, {
      persist: { store: recorded.store, namespace: 'users', value },
    });
    expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual(OK_GRACE);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.map.get(USER_KEY)).toStrictEqual(ENTRY_GRACE);
  });

  it('[MPR-10] a hit returns the output of the validator, not the stored value', async () => {
    const recorded = recordingStore();
    seedRaw(recorded.map, USER_KEY, { kind: 'ok', value: ISO, expiresAt: null });
    const source = loader<string, Date, never>(always(blow(new Error('the loader ran'))));
    const memoized = memo(source.factory, {
      persist: { store: recorded.store, namespace: 'users', value: dateSchema },
    });
    expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual({
      kind: 'ok',
      value: new Date(ISO),
    });
    expect(source.loads).toStrictEqual([]);
  });

  it.each([
    ['a string', 'text'],
    ['an empty object', {}],
    ['a defect kind', { kind: 'defect', value: ADA, error: ADA, expiresAt: null }],
    ['a text expiresAt', { kind: 'ok', value: ADA, expiresAt: 'later' }],
  ] as const)('[MPR-11] a stored %s is a miss that the load replaces', async (_label, raw) => {
    const recorded = recordingStore();
    seedRaw(recorded.map, USER_KEY, raw);
    const source = graceLoader();
    const memoized = memo(source.factory, { persist: persistIn(recorded) });
    expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual(OK_GRACE);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.map.get(USER_KEY)).toStrictEqual(ENTRY_GRACE);
  });

  it('[MPR-12] a typed failure is stored in its wire form and read back through the failure validator', async () => {
    const clock = fakeClock();
    const recorded = recordingStore();
    const persist = { ...persistIn(recorded), failure: notFoundSchema };
    const source = loader<string, User, NotFound>(always(failWith(new NotFound({ id: '1' }))));
    const first = memo(source.factory, { ttl: () => TTL_MS, clock, persist });
    const expiresAt = clock.now() + TTL_MS;
    expect((await call(first('1'), { clock })).kind).toBe('failure');
    expect(recorded.map.get(USER_KEY)).toStrictEqual({
      kind: 'failure',
      error: { name: 'NotFound', id: '1' },
      expiresAt,
    });
    const later = mustNotLoad<NotFound>();
    const second = memo(later.factory, { clock, persist });
    const outcome = await call(second('1'), { clock });
    const error = outcome.kind === 'failure' ? outcome.error : undefined;
    expect(error).toBeInstanceOf(NotFound);
    expect(error?.id).toBe('1');
    expect(later.loads).toStrictEqual([]);
  });

  it('[MPR-13] without a failure validator a failure is not stored, and a stored one is a miss', async () => {
    const clock = fakeClock();
    const recorded = recordingStore();
    const persist = persistIn(recorded);
    const failing = loader<string, User, NotFound>(always(failWith(new NotFound({ id: '1' }))));
    const first = memo(failing.factory, { persist });
    expect((await call(first('1'), { clock })).kind).toBe('failure');
    expect(recorded.sets).toStrictEqual([]);
    seedRaw(recorded.map, USER_KEY, {
      kind: 'failure',
      error: { name: 'NotFound', id: '1' },
      expiresAt: null,
    });
    const source = graceLoader();
    const second = memo(source.factory, { persist });
    expect(await call(second('1'), { clock })).toStrictEqual(OK_GRACE);
    expect(source.loads).toStrictEqual(['1']);
    expect(recorded.map.get(USER_KEY)).toStrictEqual(ENTRY_GRACE);
  });

  it.each([
    ['a defect', 'defect', blow(new Error('load failed'))],
    ['an abort', 'aborted', succeed(ADA, LOAD_MS)],
    ['a ttl of 0', 'ok', succeed(ADA)],
    ['a ttl that throws', 'defect', succeed(ADA)],
  ] as const)(
    '[MPR-14] a load that ends in %s writes nothing, and the next good load writes once',
    async (ending, kind, firstStep: Step<User, never>) => {
      const clock = fakeClock();
      const recorded = recordingStore();
      const source = loader<string, User, never>((_key, load) =>
        load === 1 ? firstStep : succeed(ADA),
      );
      let asked = 0;
      const memoized = memo(source.factory, {
        ttl: () => {
          asked += 1;
          if (asked === 1 && ending === 'a ttl of 0') return 0;
          if (asked === 1 && ending === 'a ttl that throws') {
            return throwNow(new Error('ttl failed'));
          }
          return TTL_MS;
        },
        clock,
        persist: persistIn(recorded),
      });
      const caller = start(memoized('1'), { clock });
      await flush();
      if (ending === 'an abort') caller.abort('left');
      expect((await caller.done).kind).toBe(kind);
      expect(recorded.sets).toStrictEqual([]);
      const expiresAt = clock.now() + TTL_MS;
      expect(await call(memoized('1'), { clock })).toStrictEqual({ kind: 'ok', value: ADA });
      expect(recorded.sets).toStrictEqual([
        [USER_KEY, { kind: 'ok', value: ADA, expiresAt }, TTL_MS],
      ]);
    },
  );

  it.each(['get-throws', 'get-rejects'] as const)(
    '[MPR-15] a store whose read fails (%s) is a miss, and the load is written',
    async (mode) => {
      const unhandled = watchUnhandled();
      const recorded = failingStore(mode);
      const source = graceLoader();
      const memoized = memo(source.factory, { persist: persistIn(recorded) });
      expect(await call(memoized('1'), { clock: fakeClock() })).toStrictEqual(OK_GRACE);
      await flush();
      unhandled.stop();
      expect(source.loads).toStrictEqual(['1']);
      expect(recorded.sets).toHaveLength(1);
      expect(unhandled.seen).toStrictEqual([]);
    },
  );

  it.each(['set-throws', 'set-rejects'] as const)(
    '[MPR-16] a store whose write fails (%s) is ignored, and memory keeps the value',
    async (mode) => {
      const unhandled = watchUnhandled();
      const clock = fakeClock();
      const recorded = failingStore(mode);
      const source = graceLoader();
      const memoized = memo(source.factory, { persist: persistIn(recorded) });
      expect(await call(memoized('1'), { clock })).toStrictEqual(OK_GRACE);
      expect(await call(memoized('1'), { clock })).toStrictEqual(OK_GRACE);
      await flush();
      unhandled.stop();
      expect(source.loads).toStrictEqual(['1']);
      expect(recorded.sets).toHaveLength(1);
      expect(unhandled.seen).toStrictEqual([]);
    },
  );
});
