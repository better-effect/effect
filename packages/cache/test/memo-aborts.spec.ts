import { any, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { HOUR, id, releasedOrAborted } from './support/memo-fixtures.ts';
import {
  always,
  blow,
  call,
  deferred,
  flush,
  loader,
  succeed,
  throwNow,
  untilAborted,
} from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import type { ScopedCall } from './support/scoped-call.ts';

describe('cache/memo', () => {
  it('[B-Cache-coreconc01-09] an aborted load is never stored', async () => {
    let loads = 0;
    const load: (key: string) => Op<string> = () =>
      op('m')<string>(async (ctx) => {
        loads += 1;
        if (loads === 1) {
          first.abort('stop');
          return untilAborted(ctx.signal);
        }
        return 'second';
      });
    const m = memo(load, { key: id });
    const first: ScopedCall<string, never> = start(m('k'));
    expect((await first.done).kind).toBe('aborted');
    const second = await call(m('k'));
    expect(second).toStrictEqual({ kind: 'ok', value: 'second' });
    expect(loads).toBe(2);

    const clock = fakeClock();
    let raced = 0;
    const fast = op('fast')(async (ctx) => {
      await ctx.sleep(10, { signal: ctx.signal });
      return 'fast';
    });
    const slow = op('slow')(async (ctx) => {
      await ctx.sleep(HOUR, { signal: ctx.signal });
      return 'slow';
    });
    const loadRace: (key: string) => Op<string> = () =>
      op('mr')(async (ctx) => {
        raced += 1;
        const winner = await call(any([fast, slow]), {
          clock,
          signal: ctx.signal,
        });
        return winner.kind === 'ok' ? winner.value : throwNow(new Error('race failed'));
      });
    const mr = memo(loadRace, { key: id });
    const pending = call(mr('k'), { clock });
    await flush();
    await clock.advance(10);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'fast' });
    expect(await call(mr('k'), { clock })).toStrictEqual({
      kind: 'ok',
      value: 'fast',
    });
    expect(raced).toBe(1);
  });

  it('[B-Cache-coreconc01-25] a defect reaches every waiter and is not stored', async () => {
    const clock = fakeClock();
    const kaboom = new Error('kaboom');
    const l = loader<string, number, never>(always(blow(kaboom, 10)));
    const m = memo(l.factory, { key: id });
    const waiters = [1, 2, 3].map(async () => await call(m('k'), { clock }));
    await flush();
    await clock.advance(10);
    for (const outcome of await Promise.all(waiters)) {
      expect(outcome.kind === 'defect' && outcome.defect).toBe(kaboom);
    }
    const again = call(m('k'), { clock });
    await flush();
    await clock.advance(10);
    await again;
    expect(l.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-11] one waiter aborting versus all waiters aborting', async () => {
    const clock = fakeClock();
    const l = loader<string, string, never>(always(succeed('value', 100)));
    const m = memo(l.factory, { key: id });
    const waiters = [1, 2, 3].map(() => start(m('k'), { clock }));
    await flush();
    waiters[0]?.abort('r1');
    expect(await waiters[0]?.done).toStrictEqual({ kind: 'aborted', reason: 'r1' });
    await clock.advance(100);
    expect(await waiters[1]?.done).toStrictEqual({ kind: 'ok', value: 'value' });
    expect(await waiters[2]?.done).toStrictEqual({ kind: 'ok', value: 'value' });
    expect(l.loads).toHaveLength(1);

    const cleanup = deferred<undefined>();
    const loadSignals: AbortSignal[] = [];
    let started = 0;
    const slowCleanup: (key: string) => Op<string> = () =>
      op('slowCleanup')(async (ctx) => {
        started += 1;
        loadSignals.push(ctx.signal);
        try {
          await ctx.sleep(100, { signal: ctx.signal });
          return `load-${String(started)}`;
        } finally {
          if (ctx.signal.aborted) await cleanup.promise;
        }
      });
    const second = memo(slowCleanup, { key: id });
    const all = [1, 2, 3].map(() => start(second('k'), { clock }));
    await flush();
    for (const c of all) c.abort('gone');
    await flush();
    expect(loadSignals[0]?.aborted).toBe(true);
    const fresh = call(second('k'), { clock });
    await flush();
    expect(started).toBe(2);
    await clock.advance(100);
    expect(await fresh).toStrictEqual({ kind: 'ok', value: 'load-2' });
    cleanup.resolve(undefined);
    for (const aborted of all) expect((await aborted.done).kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-05] aborting the only caller never leaves a stuck entry', async () => {
    const clock = fakeClock();
    const l1 = loader<string, string, never>((_k, n) =>
      succeed(`v-${String(n)}`, n === 1 ? 100 : 0),
    );
    const before = memo(l1.factory, { key: id });
    expect((await call(before('k'), { clock, signal: AbortSignal.abort('early') })).kind).toBe(
      'aborted',
    );
    const afterEarly = call(before('k'), { clock });
    await flush();
    await clock.advance(100);
    expect((await afterEarly).kind).toBe('ok');

    const l2 = loader<string, string, never>((_k, n) =>
      succeed(`v-${String(n)}`, n === 1 ? 100 : 0),
    );
    const during = memo(l2.factory, { key: id });
    const interrupted = start(during('k'), { clock });
    await flush();
    interrupted.abort('mid');
    expect((await interrupted.done).kind).toBe('aborted');
    expect((await call(during('k'), { clock })).kind).toBe('ok');

    const l3 = loader<string, string, never>(always(succeed('done', 100)));
    const after = memo(l3.factory, { key: id });
    const finished = start(after('k'), { clock });
    await flush();
    await clock.advance(100);
    await finished.done;
    finished.abort('late');
    expect(await call(after('k'), { clock })).toStrictEqual({
      kind: 'ok',
      value: 'done',
    });
  });

  it('[B-Request-coreother04-13] eviction racing an abort', async () => {
    const gates = [deferred<undefined>(), deferred<undefined>()];
    const loads: number[] = [];
    let keyOneLoads = 0;
    const m = memo(
      (key: number): Op<string> =>
        op('m')(async (ctx) => {
          loads.push(key);
          if (key === 1) {
            const gate = gates[keyOneLoads];
            keyOneLoads += 1;
            await releasedOrAborted(gate, ctx.signal);
          }
          return `value-${String(key)}`;
        }),
      { key: id, capacity: 1 },
    );
    const a = start(m(1));
    await flush();
    await call(m(2));
    const b = call(m(1));
    await flush();
    a.abort('a-gone');
    expect((await a.done).kind).toBe('aborted');
    const c = call(m(1));
    await flush();
    gates[1]?.resolve(undefined);
    expect(await b).toStrictEqual({ kind: 'ok', value: 'value-1' });
    expect(await c).toStrictEqual({ kind: 'ok', value: 'value-1' });
    expect(loads.filter((k) => k === 2)).toHaveLength(1);
    expect(loads.filter((k) => k === 1)).toHaveLength(2);
  });

  it('[B-Effect-coreconc01-92] memo never serves a half-finished result', async () => {
    const clock = fakeClock();
    const state = { field: 'none' };
    const loadState: (key: string) => Op<string> = () =>
      op('m')(async (ctx) => {
        state.field = 'half';
        await ctx.sleep(100, { signal: ctx.signal });
        state.field = 'done';
        return state.field;
      });
    const m = memo(loadState, { key: id });
    const starter = call(m('k'), { clock });
    await flush();
    let joinerSettled = false;
    const join = async () => {
      const outcome = await call(m('k'), { clock });
      joinerSettled = true;
      return outcome;
    };
    const joiner = join();
    await clock.advance(50);
    expect(joinerSettled).toBe(false);
    await clock.advance(50);
    expect(await joiner).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(await starter).toStrictEqual({ kind: 'ok', value: 'done' });

    const l = loader<string, string, never>((_k, n) => succeed(`load-${String(n)}`, 100));
    const mc = memo(l.factory, { key: id });
    const aborted = start(mc('k'), { clock });
    await flush();
    await clock.advance(50);
    aborted.abort('stop');
    expect((await aborted.done).kind).toBe('aborted');
    const next = call(mc('k'), { clock });
    await flush();
    await clock.advance(100);
    expect(await next).toStrictEqual({ kind: 'ok', value: 'load-2' });
  });
});
