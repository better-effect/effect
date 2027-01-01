import { DEFAULT_CLOCK, settleSync } from '@better-effect/core';
import type { Clock } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { MINUTE, id } from './support/memo-fixtures.ts';
import { call, loader, succeed, throwNow } from './support/ops.ts';

function counted() {
  return loader<string, string, never>((key, n) => succeed(`${key}-${String(n)}`));
}

function ok<A>(value: A) {
  return { kind: 'ok', value };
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
