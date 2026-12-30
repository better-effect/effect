import { DEFAULT_CLOCK, settleSync } from '@better-effect/core';
import type { Clock, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import type { MemoKey } from '../src/index.ts';
import { INVALID_MEMO_KEY_MESSAGE } from '../src/memo.ts';
import { MINUTE, failure, id } from './support/memo-fixtures.ts';
import type { Failure } from './support/memo-fixtures.ts';
import { blow, call, failWith, flush, loader, succeed, throwNow } from './support/ops.ts';

const LOAD_MS = 100;

function counted() {
  return loader<string, string, never>((key, n) => succeed(`${key}-${String(n)}`));
}

function ok<A>(value: A) {
  return { kind: 'ok', value };
}

function defectOf(outcome: Result<unknown, unknown>): unknown {
  return outcome.kind === 'defect' ? outcome.defect : undefined;
}

function thrownBy(run: () => unknown): unknown {
  const done = settleSync(run);
  return done.kind === 'defect' ? done.defect : 'nothing was thrown';
}

function brokenClock(mode: 'now' | 'monotonic' | 'monotonic-getter') {
  const boom = new Error('the clock is broken');
  const time = fakeClock();
  let broken = false;
  const read = (): number => (broken ? throwNow(boom) : time.now());
  const base: Clock = { now: mode === 'now' ? read : time.now, sleep: time.sleep };
  const getter = (): Clock =>
    Object.defineProperty(base, 'monotonic', {
      get: () => (broken ? throwNow(boom) : undefined),
    });
  const builders = {
    now: (): Clock => base,
    monotonic: (): Clock => ({ ...base, monotonic: read }),
    'monotonic-getter': getter,
  };
  return {
    boom,
    clock: builders[mode](),
    breakReads: (): void => {
      broken = true;
    },
    repair: (): void => {
      broken = false;
    },
  };
}

describe('cache/memo handle', () => {
  it('[B-Cache-coreconc01-16] invalidate makes one key load again and invalidateAll drops every key', async () => {
    const source = counted();
    const m = memo(source.factory, { key: id });
    await call(m('a'));
    await call(m('b'));
    m.invalidate('unknown');
    expect(m.size).toBe(2);
    m.invalidate('a');
    expect([m.peek('a'), m.peek('b')]).toStrictEqual([undefined, ok('b-2')]);
    expect(await call(m('a'))).toStrictEqual(ok('a-3'));
    expect(await call(m('b'))).toStrictEqual(ok('b-2'));
    m.invalidateAll();
    expect([m.size, m.peek('a'), m.peek('b')]).toStrictEqual([0, undefined, undefined]);
    expect(await call(m('b'))).toStrictEqual(ok('b-4'));
    expect(source.loads).toStrictEqual(['a', 'b', 'a', 'b']);
  });

  it('[B-Cache-coreconc01-13] peek gives the stored result of a live entry and never starts a load', async () => {
    const clock = fakeClock();
    const source = loader<string, number, Failure>((key) =>
      key === 'bad' ? failWith(failure(1)) : succeed(5, key === 'slow' ? LOAD_MS : 0),
    );
    const m = memo(source.factory, { key: id, ttl: MINUTE, clock });
    expect(m.peek('good')).toBeUndefined();
    await call(m('good'), { clock });
    await call(m('bad'), { clock });
    const slow = call(m('slow'), { clock });
    await flush();
    expect(m.peek('good')).toStrictEqual(ok(5));
    expect(m.peek('bad')).toStrictEqual({ kind: 'failure', error: failure(1) });
    expect(m.peek('slow')).toBeUndefined();
    expect(source.loads).toStrictEqual(['good', 'bad', 'slow']);
    await clock.advance(LOAD_MS);
    await slow;
    m.invalidate('good');
    expect(m.peek('good')).toBeUndefined();
    await clock.advance(MINUTE);
    expect(m.peek('bad')).toBeUndefined();
    expect(source.loads).toStrictEqual(['good', 'bad', 'slow']);
  });

  it('[B-Cache-coreconc01-14] set stores a value with no load, restarts the ttl and keeps capacity', async () => {
    const clock = fakeClock();
    const source = counted();
    const m = memo(source.factory, { key: id, ttl: MINUTE, clock, capacity: 2 });
    m.set('a', 'first');
    await clock.advance(MINUTE / 2);
    m.set('a', 'second');
    m.set('b', 'bee');
    expect(await call(m('a'))).toStrictEqual(ok('second'));
    m.set('c', 'sea');
    expect([m.peek('a'), m.peek('b'), m.peek('c')]).toStrictEqual([
      ok('second'),
      undefined,
      ok('sea'),
    ]);
    expect(source.loads).toStrictEqual([]);
    await clock.advance(MINUTE - 1);
    expect(await call(m('a'))).toStrictEqual(ok('second'));
    await clock.advance(1);
    expect(await call(m('a'))).toStrictEqual(ok('a-1'));
    expect(source.loads).toStrictEqual(['a']);
  });

  it('[B-Cache-coreconc01-15] has and size count live completed entries only', async () => {
    const clock = fakeClock();
    const source = loader<string, number, never>((key) => succeed(1, key === 'slow' ? LOAD_MS : 0));
    const m = memo(source.factory, {
      key: id,
      ttl: (_result, key) => (key === 'short' ? MINUTE : 3 * MINUTE),
      clock,
    });
    expect([m.size, m.has('short')]).toStrictEqual([0, false]);
    await call(m('short'), { clock });
    await call(m('long'), { clock });
    await call(m('other'), { clock });
    const slow = call(m('slow'), { clock });
    await flush();
    expect([m.size, m.has('short'), m.has('slow'), m.has('none')]).toStrictEqual([
      3,
      true,
      false,
      false,
    ]);
    m.invalidate('other');
    expect([m.size, m.has('other')]).toStrictEqual([2, false]);
    await clock.advance(MINUTE);
    await slow;
    expect([m.size, m.has('short'), m.has('slow')]).toStrictEqual([2, false, true]);
    m.invalidateAll();
    expect(m.size).toBe(0);
    expect(Object.keys(m).toSorted()).toStrictEqual([
      'has',
      'invalidate',
      'invalidateAll',
      'invalidateIf',
      'peek',
      'refresh',
      'set',
      'size',
    ]);
  });

  it('[B-Cache-coreconc01-17] peek and invalidate drop only a live ok value that matches', async () => {
    const source = loader<string, number, Failure>((key) =>
      key === 'bad' ? failWith(failure(1)) : succeed(key === 'old' ? 1 : 9),
    );
    const m = memo(source.factory, { key: id });
    await call(m('old'));
    await call(m('new'));
    await call(m('bad'));
    const seen: number[] = [];
    const dropStale = (key: string): boolean => {
      const found = m.peek(key);
      if (found?.kind !== 'ok') return false;
      seen.push(found.value);
      if (found.value >= 5) return false;
      m.invalidate(key);
      return true;
    };
    const dropped = ['old', 'new', 'bad', 'none'].map((key) => dropStale(key));
    expect(dropped).toStrictEqual([true, false, false, false]);
    expect(seen).toStrictEqual([1, 9]);
    expect([m.has('old'), m.has('new'), m.has('bad'), m.size]).toStrictEqual([
      false,
      true,
      true,
      2,
    ]);
  });

  it('[MHD-01] invalidateIf removes exactly the entries whose key and result pass', async () => {
    const source = loader<string, number, Failure>((key) =>
      key === 'a:2' ? failWith(failure(2)) : succeed(key.length),
    );
    const m = memo(source.factory, { key: id });
    for (const key of ['a:1', 'b:1', 'a:2', 'b:22']) await call(m(key));
    const judged: unknown[] = [];
    m.invalidateIf((key, result) => {
      judged.push([key, result]);
      return key.startsWith('a:') || (result.kind === 'ok' && result.value === 4);
    });
    expect(judged).toStrictEqual([
      ['a:1', ok(3)],
      ['b:1', ok(3)],
      ['a:2', { kind: 'failure', error: failure(2) }],
      ['b:22', ok(4)],
    ]);
    expect(['a:1', 'b:1', 'a:2', 'b:22'].map((key) => m.has(key))).toStrictEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it('[MHD-02] invalidateIf does not ask about expired or loading keys', async () => {
    const clock = fakeClock();
    const source = loader<string, number, never>((key) => succeed(1, key === 'slow' ? LOAD_MS : 0));
    const m = memo(source.factory, {
      key: id,
      ttl: (_result, key) => (key === 'short' ? MINUTE : 3 * MINUTE),
      clock,
    });
    await call(m('short'), { clock });
    await call(m('long'), { clock });
    await clock.advance(MINUTE);
    const slow = call(m('slow'), { clock });
    await flush();
    const judged: unknown[] = [];
    m.invalidateIf((key) => {
      judged.push(key);
      return true;
    });
    expect(judged).toStrictEqual(['long']);
    await clock.advance(LOAD_MS);
    await slow;
    expect(m.peek('slow')).toStrictEqual(ok(1));
  });

  it('[MHD-03] a predicate that throws reaches the caller and no entry is removed', async () => {
    const source = counted();
    const m = memo(source.factory, { key: id });
    await call(m('a'));
    await call(m('b'));
    const boom = new Error('the predicate broke');
    const thrown = thrownBy(() => {
      m.invalidateIf((key) => (key === 'a' ? true : throwNow(boom)));
    });
    expect(thrown).toBe(boom);
    expect([m.peek('a'), m.peek('b')]).toStrictEqual([ok('a-1'), ok('b-2')]);
  });

  it('[MHD-04] a predicate that writes to the memo leaves the entry that it replaced', async () => {
    const source = counted();
    const m = memo(source.factory, { key: id });
    await call(m('a'));
    await call(m('b'));
    m.invalidateIf((key) => {
      if (key === 'a') m.set('a', 'fresh');
      return true;
    });
    expect([m.peek('a'), m.peek('b'), m.size]).toStrictEqual([ok('fresh'), undefined, 1]);
  });

  it('[MHD-05] a ttl that keeps nothing removes the entry on set and a ttl that throws keeps it', () => {
    const boom = new Error('the ttl broke');
    for (const bad of [0, -1, Number.NaN]) {
      const m = memo(counted().factory, {
        key: id,
        ttl: (result) => (result.kind === 'ok' && result.value === 'drop' ? bad : MINUTE),
      });
      m.set('a', 'kept');
      m.set('a', 'drop');
      expect([m.has('a'), m.peek('a'), m.size]).toStrictEqual([false, undefined, 0]);
    }
    const m = memo(counted().factory, {
      key: id,
      ttl: (result) =>
        result.kind === 'ok' && result.value === 'explode' ? throwNow(boom) : MINUTE,
    });
    m.set('a', 'kept');
    expect(
      thrownBy(() => {
        m.set('a', 'explode');
      }),
    ).toBe(boom);
    expect(m.peek('a')).toStrictEqual(ok('kept'));
  });

  it('[MHD-06] a key that is no memo key makes each member throw the TypeError of a call', async () => {
    const source = counted();
    const holder: { key: MemoKey } = { key: 'fine' };
    Reflect.set(holder, 'key', { id: 1 });
    const m = memo(source.factory, { key: () => holder.key });
    const expected = new TypeError(`${INVALID_MEMO_KEY_MESSAGE}object`);
    expect(defectOf(await call(m('a')))).toStrictEqual(expected);
    const acts = [
      () => {
        m.invalidate(holder.key);
      },
      () => m.peek(holder.key),
      () => m.has(holder.key),
      () => {
        m.set(holder.key, 'v');
      },
    ];
    for (const act of acts) expect(thrownBy(act)).toStrictEqual(expected);
    expect(defectOf(await call(m.refresh('a')))).toStrictEqual(expected);
    expect(source.loads).toStrictEqual([]);
  });

  it('[MHD-07] a clock that throws makes peek, has, set and invalidateIf throw and change nothing', async () => {
    const rows = ['peek', 'has', 'set', 'invalidateIf'] as const;
    for (const member of rows) {
      const broken = brokenClock('now');
      const m = memo(counted().factory, { key: id, ttl: MINUTE, clock: broken.clock });
      await call(m('a'));
      broken.breakReads();
      const act = {
        peek: () => m.peek('a'),
        has: () => m.has('a'),
        set: () => {
          m.set('a', 'other');
        },
        invalidateIf: () => {
          m.invalidateIf(() => true);
        },
      }[member];
      expect(thrownBy(act)).toBe(broken.boom);
      broken.repair();
      expect(m.peek('a')).toStrictEqual(ok('a-1'));
    }
  });

  it('[MHD-08] set wins over a write that the ttl function makes', () => {
    let writes = 0;
    const target: { act: () => void } = { act: () => undefined };
    const m = memo(counted().factory, {
      key: id,
      ttl: (result) => {
        if (result.kind === 'ok' && result.value === 'outer') target.act();
        return MINUTE;
      },
    });
    target.act = () => {
      writes += 1;
      m.set('a', 'inner');
    };
    m.set('a', 'outer');
    expect(writes).toBe(1);
    expect(m.peek('a')).toStrictEqual(ok('outer'));
  });

  it('[MHD-09] has, peek, size and calls agree that an entry expired', async () => {
    const clock = fakeClock();
    const source = counted();
    const m = memo(source.factory, { key: id, ttl: MINUTE, clock });
    await call(m('a'));
    await clock.advance(MINUTE - 1);
    expect([m.has('a'), m.peek('a'), m.size]).toStrictEqual([true, ok('a-1'), 1]);
    await clock.advance(1);
    expect([m.has('a'), m.peek('a'), m.size]).toStrictEqual([false, undefined, 0]);
    expect(await call(m('a'))).toStrictEqual(ok('a-2'));
  });

  it('[MHD-10] a memo with no argument takes its members with no key', async () => {
    let loads = 0;
    const source = loader<undefined, number, never>(() => {
      loads += 1;
      return succeed(loads);
    });
    const m = memo(() => source.factory(undefined));
    m.set(undefined, 7);
    expect([m.has(), m.peek()]).toStrictEqual([true, ok(7)]);
    m.invalidate();
    expect([m.has(), m.peek(), m.size]).toStrictEqual([false, undefined, 0]);
    expect(await call(m.refresh())).toStrictEqual(ok(1));
    expect(m.peek()).toStrictEqual(ok(1));
  });

  it('[MHD-11] [regression] calling a memo and running the op is unchanged', async () => {
    const source = loader<string, number, never>((key) =>
      key === 'bad' ? blow(new Error('bad load')) : succeed(key.length),
    );
    const m = memo(source.factory, { key: id, clock: DEFAULT_CLOCK });
    expect(await call(m('one'))).toStrictEqual(ok(3));
    expect(await call(m('one'))).toStrictEqual(ok(3));
    expect(await call(m('three'))).toStrictEqual(ok(5));
    expect((await call(m('bad'))).kind).toBe('defect');
    expect(source.loads).toStrictEqual(['one', 'three', 'bad']);
  });

  it('[MHD-12] size, has and peek remove nothing and do not count as use for capacity', async () => {
    let wall = 0;
    const clock: Clock = { now: () => wall, sleep: DEFAULT_CLOCK.sleep };
    const source = counted();
    const m = memo(source.factory, { key: id, ttl: MINUTE, clock, capacity: 2 });
    await call(m('a'));
    await call(m('b'));
    expect([m.has('a'), m.peek('a'), m.size]).toStrictEqual([true, ok('a-1'), 2]);
    await call(m('c'));
    expect([m.has('a'), m.has('b'), m.has('c')]).toStrictEqual([false, true, true]);
    wall = MINUTE;
    expect([m.size, m.has('b'), m.peek('c')]).toStrictEqual([0, false, undefined]);
    wall = MINUTE - 1;
    expect([m.size, m.has('b'), m.peek('c')]).toStrictEqual([2, true, ok('c-3')]);
  });

  it('[MHD-32] size does not throw while the clock is broken and counts the entries that never expire', async () => {
    for (const mode of ['now', 'monotonic', 'monotonic-getter'] as const) {
      const broken = brokenClock(mode);
      const source = counted();
      const m = memo(source.factory, {
        key: id,
        ttl: (_result, key) => (key === 'forever' ? Number.POSITIVE_INFINITY : MINUTE),
        clock: broken.clock,
        capacity: 2,
      });
      await call(m('finite'));
      await call(m('forever'));
      expect(m.size).toBe(2);
      broken.breakReads();
      expect(m.size).toBe(1);
      broken.repair();
      expect(m.size).toBe(2);
      await call(m('third'));
      expect([m.has('finite'), m.has('forever'), m.has('third')]).toStrictEqual([
        false,
        true,
        true,
      ]);
      expect(source.loads).toStrictEqual(['finite', 'forever', 'third']);
    }
  });
});
