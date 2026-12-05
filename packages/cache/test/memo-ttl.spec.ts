import { op } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { HOUR, MINUTE, SECOND, failure, id } from './support/memo-fixtures.ts';
import type { Failure } from './support/memo-fixtures.ts';
import { always, call, failWith, flush, loader, succeed } from './support/ops.ts';

describe('cache/memo', () => {
  it('[B-Cache-coreconc01-03] default ttl keeps successes and typed failures alike (supersedes success-only default)', async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, { key: id });
    const outcomes = [];
    outcomes.push(await call(m('k'), { clock }));
    outcomes.push(await call(m('k'), { clock }));
    await clock.advance(1000 * HOUR);
    outcomes.push(await call(m('k'), { clock }));
    for (const outcome of outcomes) expect(outcome.kind === 'failure' && outcome.error).toBe(F1);
    expect(l.loads).toHaveLength(1);

    const good = loader<string, number, never>(always(succeed(5)));
    const mg = memo(good.factory, { key: id });
    const values = [];
    values.push(await call(mg('k'), { clock }));
    values.push(await call(mg('k'), { clock }));
    await clock.advance(1000 * HOUR);
    values.push(await call(mg('k'), { clock }));
    expect(values.map((v) => v.kind === 'ok' && v.value)).toEqual([5, 5, 5]);
    expect(good.loads).toHaveLength(1);
  });

  it('[new] a fixed numeric ttl stores failures and successes for that long', async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, { key: id, ttl: 1000 });
    const at0 = await call(m('k'), { clock });
    await clock.advance(999);
    const at999 = await call(m('k'), { clock });
    expect(l.loads).toHaveLength(1);
    expect(at0.kind === 'failure' && at0.error).toBe(F1);
    expect(at999.kind === 'failure' && at999.error).toBe(F1);
    await clock.advance(2);
    const at1001 = await call(m('k'), { clock });
    expect(at1001).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
    await clock.advance(499);
    expect(await call(m('k'), { clock })).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
  });

  it("[new] success-only caching is the caller's choice", async () => {
    const F1 = failure(1);
    const clock = fakeClock();
    const l = loader<string, number, Failure>((_k, n) => (n === 1 ? failWith(F1) : succeed(7)));
    const m = memo(l.factory, {
      key: id,
      ttl: (r: Result<number, Failure>) => (r.kind === 'ok' ? 60000 : 0),
    });
    const first = await call(m('k'), { clock });
    const second = await call(m('k'), { clock });
    const third = await call(m('k'), { clock });
    expect(first.kind === 'failure' && first.error).toBe(F1);
    expect(second).toEqual({ kind: 'ok', value: 7 });
    expect(third).toEqual({ kind: 'ok', value: 7 });
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-04] result dependent ttl replays failures and expires successes', async () => {
    const ttl = (r: Result<number, Failure>): number => (r.kind === 'ok' ? HOUR : SECOND);
    const clock = fakeClock();
    const bad = loader<string, number, Failure>(always(failWith(failure(1))));
    const mb = memo(bad.factory, { key: id, ttl });
    await call(mb('k'), { clock });
    await clock.advance(500);
    await call(mb('k'), { clock });
    expect(bad.loads).toHaveLength(1);
    await clock.advance(600);
    await call(mb('k'), { clock });
    expect(bad.loads).toHaveLength(2);

    const good = loader<string, number, Failure>(always(succeed(1)));
    const mg = memo(good.factory, { key: id, ttl });
    await call(mg('k'), { clock });
    await clock.advance(30 * MINUTE);
    await call(mg('k'), { clock });
    await clock.advance(29 * MINUTE);
    await call(mg('k'), { clock });
    expect(good.loads).toHaveLength(1);
    await clock.advance(2 * MINUTE);
    await call(mg('k'), { clock });
    expect(good.loads).toHaveLength(2);

    const forever = loader<string, number, never>(always(succeed(1)));
    const mi = memo(forever.factory, {
      key: id,
      ttl: Number.POSITIVE_INFINITY,
    });
    await call(mi('k'), { clock });
    await clock.advance(10000 * HOUR);
    await call(mi('k'), { clock });
    expect(forever.loads).toHaveLength(1);
  });

  it('[B-Cache-coreconc01-05] ttl is called once per completed load with the result and key', async () => {
    const calls: {
      readonly result: Result<string, Failure>;
      readonly key: string | number;
    }[] = [];
    const ttl = (result: Result<string, Failure>, key: string | number): number => {
      calls.push({ result, key });
      if (result.kind !== 'ok') return SECOND;
      return key === 'short' ? MINUTE : HOUR;
    };
    const clock = fakeClock();
    const l = loader<string, string, Failure>((k) =>
      k === 'bad' ? failWith(failure(1)) : succeed(`v-${k}`),
    );
    const m = memo(l.factory, { key: id, ttl });
    for (const k of ['short', 'long', 'bad']) await call(m(k), { clock });
    for (const k of ['short', 'long', 'bad']) await call(m(k), { clock });
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => [c.result.kind === 'ok', c.key])).toEqual([
      [true, 'short'],
      [true, 'long'],
      [false, 'bad'],
    ]);
    expect(l.loads).toHaveLength(3);

    const controller = abortController();
    const hanging = loader<string, string, Failure>(always(succeed('never', HOUR)));
    const mh = memo(hanging.factory, { key: id, ttl });
    const aborted = call(mh('stuck'), { clock, signal: controller.signal });
    await flush();
    controller.abort('stop');
    expect((await aborted).kind).toBe('aborted');
    expect(calls).toHaveLength(3);

    await clock.advance(SECOND + 1);
    await call(m('short'), { clock });
    await call(m('long'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad']);
    await call(m('bad'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad', 'bad']);
    await clock.advance(MINUTE);
    await call(m('long'), { clock });
    expect(l.loads).toHaveLength(4);
    await call(m('short'), { clock });
    expect(l.loads).toEqual(['short', 'long', 'bad', 'bad', 'short']);
    await clock.advance(HOUR);
    await call(m('long'), { clock });
    expect(l.loads.at(-1)).toBe('long');
  });

  it('[B-Cache-coreconc01-06] a zero ttl delivers to waiters but stores nothing', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(3, 10)));
    const m = memo(l.factory, { key: id, ttl: () => 0 });
    const waiters = [call(m('k'), { clock }), call(m('k'), { clock })];
    await flush();
    await clock.advance(10);
    expect((await Promise.all(waiters)).map((o) => o.kind === 'ok' && o.value)).toEqual([3, 3]);
    const later = call(m('k'), { clock });
    await flush();
    await clock.advance(10);
    await later;
    expect(l.loads).toHaveLength(2);

    const capped = loader<string, number, never>(always(succeed(1)));
    const mc = memo(capped.factory, {
      key: id,
      capacity: 2,
      ttl: (_r: Result<number, never>, key: string | number) =>
        key === 'x' ? 0 : Number.POSITIVE_INFINITY,
    });
    for (const k of ['a', 'x', 'b']) await call(mc(k), { clock });
    for (const k of ['a', 'b']) await call(mc(k), { clock });
    expect(capped.loads).toEqual(['a', 'x', 'b']);
  });

  it('[B-Cache-coreconc01-12] ttl counts from completion', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('slow', 2 * MINUTE)));
    const m = memo(l.factory, { key: id, ttl: MINUTE });
    const first = call(m('k'), { clock });
    await flush();
    await clock.advance(MINUTE);
    const joiner = call(m('k'), { clock });
    await flush();
    await clock.advance(MINUTE);
    expect(await first).toEqual({ kind: 'ok', value: 'slow' });
    expect(await joiner).toEqual({ kind: 'ok', value: 'slow' });
    await clock.advance(30 * SECOND);
    await call(m('k'), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(31 * SECOND);
    const reload = call(m('k'), { clock });
    await flush();
    expect(l.loads).toHaveLength(2);
    await clock.advance(2 * MINUTE);
    await reload;
  });

  it('[new] a failure stored under the default ttl is a Result replay, not a rerun of cleanup', async () => {
    const F1 = failure(1);
    let cleanups = 0;
    let loads = 0;
    const load: (key: string) => Op<never, Failure> = () =>
      op<{ errors: Failure }>('m')(async (ctx) => {
        loads += 1;
        try {
          return ctx.fail(F1);
        } finally {
          await Promise.resolve();
          cleanups += 1;
        }
      });
    const m = memo(load, { key: id });
    const first = await call(m('k'));
    const second = await call(m('k'));
    expect(first.kind === 'failure' && first.error).toBe(F1);
    expect(second.kind === 'failure' && second.error).toBe(F1);
    expect(cleanups).toBe(1);
    expect(loads).toBe(1);
  });
});
