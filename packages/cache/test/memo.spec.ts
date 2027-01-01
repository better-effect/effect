import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MEMO_CAPACITY, DEFAULT_MEMO_IN_FLIGHT, memo } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import { failure, id } from './support/memo-fixtures.ts';
import type { Failure } from './support/memo-fixtures.ts';
import { always, call, failWith, flush, loader, succeed, throwNow } from './support/ops.ts';

const SPEC_TIMEOUT_MS = 20_000;
const WAIT_FLOOR_MS = 5;
const LINEAR_SCALING_SLACK = 30;

describe('cache/memo', () => {
  it('[B-Cache-coreconc01-01] hit and miss per key', async () => {
    const l = loader<string | number, string, never>((k) => succeed(`v-${String(k)}`));
    const m = memo(l.factory, { key: id });
    const results: unknown[] = [];
    for (const k of ['a', 'a', 'b', 1, 1]) results.push(await call(m(k)));
    expect(l.loads).toStrictEqual(['a', 'b', 1]);
    expect(results).toStrictEqual([
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-b' },
      { kind: 'ok', value: 'v-1' },
      { kind: 'ok', value: 'v-1' },
    ]);
    await call(m('1'));
    expect(l.loads).toStrictEqual(['a', 'b', 1, '1']);
  });

  it('[B-Cache-coreconc01-22] identity is the derived key', async () => {
    interface Args {
      readonly id: number;
      readonly name: string;
    }
    const l = loader<Args, { readonly label: string }, never>((args) =>
      succeed({ label: `${String(args.id)}:${args.name}` }),
    );
    const m = memo(l.factory, {
      key: ({ id: ident, name }: Args) => `${String(ident)}:${name}`,
    });
    const first = await call(m({ id: 1, name: 'x' }));
    const second = await call(m({ id: 1, name: 'x' }));
    expect(l.loads).toHaveLength(1);
    expect(first.kind === 'ok' && first.value).toBe(second.kind === 'ok' && second.value);
    await call(m({ id: 1, name: 'y' }));
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-02] concurrent callers share one in-flight load', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(5, 100)));
    const m = memo(l.factory, { key: id });
    const calls = [1, 2, 3].map(async () => await call(m('k'), { clock }));
    await flush();
    await clock.advance(100);
    const results = await Promise.all(calls);
    expect(l.loads).toHaveLength(1);
    expect(results).toStrictEqual([
      { kind: 'ok', value: 5 },
      { kind: 'ok', value: 5 },
      { kind: 'ok', value: 5 },
    ]);

    const F = failure(1);
    const failing = loader<string, number, Failure>(always(failWith(F, 100)));
    const mf = memo(failing.factory, { key: id });
    const failed = [1, 2, 3].map(async () => await call(mf('k'), { clock }));
    await flush();
    await clock.advance(100);
    for (const outcome of await Promise.all(failed)) {
      expect(outcome.kind === 'failure' && outcome.error).toBe(F);
    }
    expect(failing.loads).toHaveLength(1);
  });

  it(
    '[B-Request-coreother04-09] very many waiters do not slow down per waiter',
    async () => {
      const timed = async (
        waiters: number,
      ): Promise<{ ms: number; loads: number; ok: boolean }> => {
        const l = loader<string, number, never>(always(succeed(1)));
        const slow = (key: string): Op<number> =>
          op('slow')(async (ctx) => {
            await Promise.resolve();
            const o = await call(l.factory(key), { signal: ctx.signal });
            return o.kind === 'ok' ? o.value : 0;
          });
        const m = memo(slow, { key: id, capacity: 1 });
        const started = performance.now();
        const calls = Array.from({ length: waiters }, async () => await call(m('k')));
        const results = await Promise.all(calls);
        return {
          ms: performance.now() - started,
          loads: l.loads.length,
          ok: results.every((r) => r.kind === 'ok'),
        };
      };
      await timed(200);
      const smalls = [await timed(2000), await timed(2000), await timed(2000)];
      const larges = [await timed(20000), await timed(20000), await timed(20000)];
      const small = Math.max(...smalls.map((r) => r.ms));
      const large = Math.min(...larges.map((r) => r.ms));
      for (const r of larges) {
        expect(r.loads).toBe(1);
        expect(r.ok).toBe(true);
      }
      expect(large).toBeLessThanOrEqual(LINEAR_SCALING_SLACK * Math.max(small, WAIT_FLOOR_MS));
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-91] memoising a single op as a zero argument factory', async () => {
    const clock = fakeClock();
    let runs = 0;
    const sub = op('sub')(async (ctx) => {
      runs += 1;
      await ctx.sleep(10, { signal: ctx.signal });
      return 1;
    });
    const m = memo(() => sub);
    const calls = [1, 2, 3].map(async () => await call(m(), { clock }));
    await flush();
    await clock.advance(10);
    const results = await Promise.all(calls);
    expect(runs).toBe(1);
    expect(results.every((r) => r.kind === 'ok' && r.value === 1)).toBe(true);

    let innerRuns = 0;
    const joined: Promise<unknown>[] = [];
    const joining = memo((): Op<number> =>
      op('joining')(async () => {
        innerRuns += 1;
        joined.push(startJoining());
        return await Promise.resolve(42);
      }),
    );
    const joiningCall = (): Op<number> => joining();
    const startJoining = async (): Promise<unknown> => await call(joiningCall());
    const outer = await call(joining());
    expect(outer).toStrictEqual({ kind: 'ok', value: 42 });
    expect(await Promise.all(joined)).toStrictEqual([{ kind: 'ok', value: 42 }]);
    expect(innerRuns).toBe(1);

    let failedRuns = 0;
    const failingSub = op<{ errors: Failure }>('failingSub')((ctx) => {
      failedRuns += 1;
      return ctx.fail(failure(1));
    });
    const mf = memo(() => failingSub, { ttl: 1000 });
    await call(mf(), { clock });
    await call(mf(), { clock });
    expect(failedRuns).toBe(1);
  });

  it('[B-Cache-coreconc01-21] least recently used eviction on capacity', async () => {
    const keysOf = (keys: readonly string[]) => keys;
    const evicting = loader<string, string, never>((k) => succeed(k));
    const m = memo(evicting.factory, { key: id, capacity: 3 });
    for (const k of keysOf(['a', 'b', 'c', 'd'])) await call(m(k));
    for (const k of ['b', 'c', 'd']) await call(m(k));
    expect(evicting.loads).toStrictEqual(['a', 'b', 'c', 'd']);
    await call(m('a'));
    expect(evicting.loads).toHaveLength(5);

    const touched = loader<string, string, never>((k) => succeed(k));
    const mt = memo(touched.factory, { key: id, capacity: 3 });
    for (const k of ['a', 'b', 'c']) await call(mt(k));
    await call(mt('a'));
    await call(mt('d'));
    for (const k of ['a', 'c', 'd']) await call(mt(k));
    expect(touched.loads).toStrictEqual(['a', 'b', 'c', 'd']);
    await call(mt('b'));
    expect(touched.loads).toHaveLength(5);

    const single = loader<string, string, never>((k) => succeed(k));
    const ms = memo(single.factory, { key: id, capacity: 1 });
    await call(ms('a'));
    await call(ms('b'));
    await call(ms('b'));
    expect(single.loads).toStrictEqual(['a', 'b']);
    await call(ms('a'));
    expect(single.loads).toStrictEqual(['a', 'b', 'a']);

    const wide = loader<number, number, never>((k) => succeed(k));
    const mw = memo(wide.factory, { key: id, capacity: 10000 });
    for (let k = 0; k < 100; k += 1) await call(mw(k));
    for (let k = 0; k < 100; k += 1) await call(mw(k));
    expect(wide.loads).toHaveLength(100);
    expect(DEFAULT_MEMO_CAPACITY).toBe(1000);
  });

  it('[B-Cache-coreconc01-23] the loader sees the deps of the starting caller', async () => {
    const clock = fakeClock();
    let loads = 0;
    const load: (key: string) => Op<number, never, { config: { value: number } }> = () =>
      op<{ deps: { config: { value: number } } }>('m')(async (ctx) => {
        loads += 1;
        await ctx.sleep(10, { signal: ctx.signal });
        return ctx.deps.config.value;
      });
    const m = memo(load, { key: id });
    const first = run(m('k'), { config: { value: 42 } }, { clock });
    const second = run(m('k'), { config: { value: 7 } }, { clock });
    await flush();
    await clock.advance(10);
    expect(await first).toStrictEqual({ kind: 'ok', value: 42 });
    expect(await second).toStrictEqual({ kind: 'ok', value: 42 });
    expect(loads).toBe(1);
  });

  it('[B-Request-coreother04-11] nested memoisation', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('inner', 10)));
    const inner = memo(l.factory, { key: id });
    const outer = memo((k: string) => inner(k), { key: id });
    const both = [call(inner('a'), { clock }), call(outer('a'), { clock })];
    await flush();
    await clock.advance(10);
    await Promise.all(both);
    expect(l.loads).toHaveLength(1);
    expect(await call(outer('a'), { clock })).toStrictEqual({
      kind: 'ok',
      value: 'inner',
    });
    expect(l.loads).toHaveLength(1);
  });

  it('[s2-only] invalid options', async () => {
    const l = loader<string, number, never>(always(succeed(1)));
    expect(() => memo(l.factory, { key: id, capacity: 0 })).toThrow(RangeError);
    expect(() => memo(l.factory, { key: id, capacity: -1 })).toThrow(RangeError);
    expect(() => memo(l.factory, { key: id, capacity: 2.5 })).toThrow(RangeError);
    typeOnly(() => {
      // @ts-expect-error -- a factory with two arguments needs `key`
      memo((prefix: string, suffix: string) => l.factory(`${prefix}${suffix}`));
      // @ts-expect-error -- a factory with an object argument needs `key`
      memo((input: { readonly id: string }) => l.factory(input.id), { ttl: 1 });
      // @ts-expect-error -- the boolean option is gone
      memo(l.factory, { key: id, shareInFlight: false });
      // @ts-expect-error -- only 'share' and 'separate' are values
      memo(l.factory, { key: id, inFlight: 'shared' });
      // @ts-expect-error -- a boolean is not a value
      memo(l.factory, { key: id, inFlight: true });
    });

    for (const bad of [Number.NaN, -5]) {
      const counting = loader<string, number, never>(always(succeed(1)));
      const m = memo(counting.factory, { key: id, ttl: () => bad });
      expect(await call(m('k'))).toStrictEqual({ kind: 'ok', value: 1 });
      expect(await call(m('k'))).toStrictEqual({ kind: 'ok', value: 1 });
      expect(counting.loads).toHaveLength(2);
    }

    const boom = new Error('ttl boom');
    const throwing = loader<string, number, never>(always(succeed(1)));
    const mt = memo(throwing.factory, { key: id, ttl: () => throwNow(boom) });
    const outcome = await call(mt('k'));
    expect(outcome.kind === 'defect' && outcome.defect).toBe(boom);
    await call(mt('k'));
    expect(throwing.loads).toHaveLength(2);
  });

  it('[V-16] concurrent loads share by default and with inFlight share', async () => {
    const clock = fakeClock();
    for (const options of [{ key: id, inFlight: 'share' } as const, { key: id }]) {
      const l = loader<string, number, never>(always(succeed(1, 10)));
      const m = memo(l.factory, options);
      const both = [call(m('k'), { clock }), call(m('k'), { clock })];
      await flush();
      expect(l.loads).toHaveLength(1);
      await clock.advance(10);
      expect(await Promise.all(both)).toStrictEqual([
        { kind: 'ok', value: 1 },
        { kind: 'ok', value: 1 },
      ]);
    }
    expect(DEFAULT_MEMO_IN_FLIGHT).toBe('share');
    expect(Object.keys(await import('../src/index.ts'))).not.toContain('DEFAULT_SHARE_IN_FLIGHT');
  });

  it('[V-16] inFlight separate gives each call its own load', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>((_k, n) => succeed(n, n === 1 ? 20 : 10));
    const m = memo(l.factory, { key: id, inFlight: 'separate' });
    const first = call(m('k'), { clock });
    const second = call(m('k'), { clock });
    await flush();
    expect(l.loads).toHaveLength(2);
    await clock.advance(10);
    expect(await second).toStrictEqual({ kind: 'ok', value: 2 });
    await clock.advance(10);
    expect(await first).toStrictEqual({ kind: 'ok', value: 1 });
    expect(await call(m('k'), { clock })).toStrictEqual({ kind: 'ok', value: 1 });
    expect(l.loads).toHaveLength(2);
  });

  it('[V-16] inFlight is read once at the call', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(1, 10)));
    const options: { key: typeof id; inFlight: 'share' | 'separate' } = {
      key: id,
      inFlight: 'separate',
    };
    const m = memo(l.factory, options);
    options.inFlight = 'share';
    const both = [call(m('k'), { clock }), call(m('k'), { clock })];
    await flush();
    expect(l.loads).toHaveLength(2);
    await clock.advance(10);
    await Promise.all(both);
  });

  it('[new] memo and batch are separate features', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>((k) => succeed(k, 10));
    const m = memo(l.factory, { key: id });
    const together = [call(m('a'), { clock }), call(m('b'), { clock })];
    await flush();
    await clock.advance(10);
    await Promise.all(together);
    expect(l.loads).toStrictEqual(['a', 'b']);
  });
});
