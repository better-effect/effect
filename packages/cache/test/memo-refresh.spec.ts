import { op } from '@better-effect/core';
import type { Op, OpContext, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { MINUTE, failure, id } from './support/memo-fixtures.ts';
import type { Failure } from './support/memo-fixtures.ts';
import { call, deferred, failWith, flush, loader, succeed, blow, throwNow } from './support/ops.ts';
import type { Deferred, Step } from './support/ops.ts';
import { start } from './support/scoped-call.ts';

const LOAD_MS = 50;
const HALF_LOAD_MS = 25;
const ENDINGS = ['ok', 'failure', 'zero ttl', 'aborted'] as const;
const WRITES = ['invalidate', 'invalidateAll', 'set'] as const;

function held() {
  const gates: Deferred<Step<string, Failure>>[] = [];
  const loads: string[] = [];
  const factory = (key: string): Op<string, Failure> =>
    op<{ errors: Failure }>('held')(async (ctx: OpContext<Failure, object>): Promise<string> => {
      loads.push(key);
      const gate = deferred<Step<string, Failure>>();
      gates.push(gate);
      ctx.signal.addEventListener(
        'abort',
        () => {
          gate.reject(ctx.signal.reason);
        },
        { once: true },
      );
      const step = await gate.promise;
      if (step.kind === 'throw') return throwNow(step.thrown);
      if (step.kind === 'fail') return ctx.fail(step.error);
      return step.value;
    });
  const release = async (index: number, step: Step<string, Failure>): Promise<void> => {
    gates[index]?.resolve(step);
    await flush();
  };
  return { factory, loads, release };
}

function ok<A>(value: A) {
  return { kind: 'ok', value };
}

function failed(n: number) {
  return { kind: 'failure', error: failure(n) };
}

function zeroFor(result: Result<string, Failure>): number {
  const zero = result.kind === 'ok' ? result.value === 'zero' : true;
  return zero ? 0 : MINUTE;
}

interface Writable {
  readonly invalidate: (key: string) => void;
  readonly invalidateAll: () => void;
  readonly set: (key: string, value: string) => void;
}

function write(target: Writable, how: (typeof WRITES)[number]): void {
  if (how === 'invalidate') target.invalidate('a');
  else if (how === 'invalidateAll') target.invalidateAll();
  else target.set('a', 'written');
}

function after(how: (typeof WRITES)[number]) {
  return how === 'set' ? ok('written') : undefined;
}

describe('cache/memo refresh', () => {
  it('[B-Cache-coreconc01-08] a set value survives the end of an older load or refresh', async () => {
    for (const older of ['call', 'refresh'] as const) {
      for (const ending of ENDINGS) {
        const source = held();
        const m = memo(source.factory, { key: id, ttl: zeroFor });
        const pending = start(older === 'call' ? m('a') : m.refresh('a'));
        await flush();
        m.set('a', 'written');
        if (ending === 'aborted') pending.abort('gone');
        else {
          const value = ending === 'zero ttl' ? 'zero' : 'old';
          await source.release(0, ending === 'failure' ? failWith(failure(1)) : succeed(value));
        }
        const expected = {
          ok: ok('old'),
          failure: failed(1),
          'zero ttl': ok('zero'),
          aborted: { kind: 'aborted', reason: 'gone' },
        }[ending];
        expect(await pending.done).toStrictEqual(expected);
        expect([m.peek('a'), m.size]).toStrictEqual([ok('written'), 1]);
      }
    }
  });

  it('[B-Cache-coreconc01-10] invalidate during a load leaves its caller and starts a new load', async () => {
    const clock = fakeClock();
    const source = loader<string, string, never>((_key, n) => succeed(`v${String(n)}`, LOAD_MS));
    const m = memo(source.factory, { key: id });
    const first = call(m('a'), { clock });
    await flush();
    await clock.advance(HALF_LOAD_MS);
    m.invalidate('a');
    const second = call(m('a'), { clock });
    await flush();
    await clock.advance(HALF_LOAD_MS);
    expect(await first).toStrictEqual(ok('v1'));
    expect(m.peek('a')).toBe(undefined);
    await clock.advance(HALF_LOAD_MS);
    expect(await second).toStrictEqual(ok('v2'));
    expect(await call(m('a'), { clock })).toStrictEqual(ok('v2'));
    expect(source.loads).toHaveLength(2);
  });

  it('[B-Effect-coreconc01-94] an invalidated load that ends last does not replace the newer value', async () => {
    const source = held();
    const m = memo(source.factory, { key: id });
    const first = call(m('a'));
    await flush();
    m.invalidate('a');
    const second = call(m('a'));
    await flush();
    await source.release(1, succeed('2'));
    await source.release(0, succeed('1'));
    expect([await first, await second]).toStrictEqual([ok('1'), ok('2')]);
    expect(await call(m('a'))).toStrictEqual(ok('2'));
    expect(source.loads).toHaveLength(2);
  });

  it('[B-Cache-coreconc01-18] refresh always loads, replaces the entry and restarts its ttl', async () => {
    const clock = fakeClock();
    const source = loader<string, number, Failure>((_key, n) =>
      n === 1 ? failWith(failure(1)) : succeed(n),
    );
    const m = memo(source.factory, { key: id, ttl: 60 * MINUTE, clock });
    expect(await call(m('a'))).toStrictEqual(failed(1));
    expect(await call(m.refresh('a'))).toStrictEqual(ok(2));
    await clock.advance(45 * MINUTE);
    expect(await call(m.refresh('a'))).toStrictEqual(ok(3));
    await clock.advance(30 * MINUTE);
    expect(await call(m('a'))).toStrictEqual(ok(3));
    await clock.advance(31 * MINUTE);
    expect(await call(m('a'))).toStrictEqual(ok(4));

    const gated = held();
    const other = memo(gated.factory, { key: id });
    other.set('a', 'old');
    const refreshed = call(other.refresh('a'));
    await flush();
    expect(await call(other('a'))).toStrictEqual(ok('old'));
    await gated.release(0, succeed('new'));
    expect(await refreshed).toStrictEqual(ok('new'));
    expect(other.peek('a')).toStrictEqual(ok('new'));
  });

  it('[B-Cache-coreconc01-19] three refreshes of a key load three times and settle in call order', async () => {
    const source = held();
    const m = memo(source.factory, { key: id });
    m.set('a', 'old');
    const settled: unknown[] = [];
    const callers: Promise<void>[] = [];
    for (let i = 0; i < 3; i += 1) {
      callers.push(
        call(m.refresh('a')).then((outcome) => {
          settled.push(outcome);
        }),
      );
    }
    await flush();
    expect(source.loads).toStrictEqual(['a', 'a', 'a']);
    await source.release(2, succeed('3'));
    expect(settled).toStrictEqual([]);
    expect(m.peek('a')).toStrictEqual(ok('3'));
    await source.release(1, succeed('2'));
    await source.release(0, succeed('1'));
    await Promise.all(callers);
    expect(settled).toStrictEqual([ok('1'), ok('2'), ok('3')]);
    expect(m.peek('a')).toStrictEqual(ok('3'));
  });

  it('[B-Cache-coreconc01-20] a refresh of a missing key that keeps nothing leaves no entry', async () => {
    for (const ending of ['aborted', 'zero ttl failure'] as const) {
      const source = held();
      const m = memo(source.factory, { key: id, ttl: zeroFor });
      const pending = start(m.refresh('a'));
      await flush();
      if (ending === 'aborted') pending.abort('gone');
      else await source.release(0, failWith(failure(2)));
      expect(await pending.done).toStrictEqual(
        ending === 'aborted' ? { kind: 'aborted', reason: 'gone' } : failed(2),
      );
      expect([m.peek('a'), m.has('a'), m.size]).toStrictEqual([undefined, false, 0]);
      const next = call(m('a'));
      await flush();
      expect(source.loads).toHaveLength(2);
      await source.release(1, succeed('next'));
      expect(await next).toStrictEqual(ok('next'));
    }
  });

  it('[MHD-13] a refresh that ends as a defect keeps the old entry', async () => {
    const boom = new Error('boom');
    for (const source of ['loader', 'ttl'] as const) {
      const l = held();
      const m = memo(l.factory, {
        key: id,
        ttl: (result) =>
          result.kind === 'ok' && result.value === 'explode' ? throwNow(boom) : MINUTE,
      });
      m.set('a', 'old');
      const pending = call(m.refresh('a'));
      await flush();
      await l.release(0, source === 'loader' ? blow(boom) : succeed('explode'));
      const outcome = await pending;
      expect(outcome.kind === 'defect' ? outcome.defect : outcome).toBe(boom);
      expect(m.peek('a')).toStrictEqual(ok('old'));
    }
  });

  it('[MHD-14] a refresh with a ttl of zero or less or NaN removes the old entry', async () => {
    for (const ms of [0, -1, Number.NaN]) {
      for (const ending of ['ok', 'failure'] as const) {
        const source = held();
        const m = memo(source.factory, {
          key: id,
          ttl: (result) => (result.kind === 'ok' && result.value === 'old' ? MINUTE : ms),
        });
        m.set('a', 'old');
        const pending = call(m.refresh('a'));
        await flush();
        await source.release(0, ending === 'ok' ? succeed('new') : failWith(failure(3)));
        expect(await pending).toStrictEqual(ending === 'ok' ? ok('new') : failed(3));
        expect([m.peek('a'), m.size]).toStrictEqual([undefined, 0]);
      }
    }
  });

  it('[MHD-15] calls join a refresh of a missing key and leave nothing when all abort', async () => {
    const source = held();
    const m = memo(source.factory, { key: id });
    const refreshed = call(m.refresh('a'));
    await flush();
    const joined = call(m('a'));
    await flush();
    expect(source.loads).toHaveLength(1);
    await source.release(0, succeed('one'));
    expect([await refreshed, await joined]).toStrictEqual([ok('one'), ok('one')]);

    const first = start(m.refresh('b'));
    await flush();
    const second = start(m('b'));
    await flush();
    first.abort('first');
    second.abort('second');
    expect([await first.done, await second.done]).toStrictEqual([
      { kind: 'aborted', reason: 'first' },
      { kind: 'aborted', reason: 'second' },
    ]);
    const next = call(m('b'));
    await flush();
    expect(source.loads).toStrictEqual(['a', 'b', 'b']);
    await source.release(2, succeed('two'));
    expect(await next).toStrictEqual(ok('two'));
  });

  it('[MHD-16] a refresh that is already aborted ends aborted and loads nothing', async () => {
    const source = held();
    const m = memo(source.factory, { key: id });
    m.set('a', 'old');
    const outcome = await call(m.refresh('a'), { signal: AbortSignal.abort('early') });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'early' });
    expect([source.loads, m.peek('a')]).toStrictEqual([[], ok('old')]);
  });

  it('[MHD-17] a write during a separate load keeps that load out of the cache', async () => {
    for (const how of WRITES) {
      const source = held();
      const m = memo(source.factory, { key: id, inFlight: 'separate' });
      const older = call(m('a'));
      await flush();
      write(m, how);
      await source.release(0, succeed('stale'));
      expect(await older).toStrictEqual(ok('stale'));
      expect(m.peek('a')).toStrictEqual(after(how));
    }
  });

  it('[MHD-18] a write during the ttl call keeps that load out of the cache', async () => {
    for (const how of WRITES) {
      const source = held();
      const target: { act: () => void } = { act: () => undefined };
      const m = memo(source.factory, {
        key: id,
        inFlight: 'separate',
        ttl: (result) => {
          if (result.kind === 'ok' && result.value === 'stale') target.act();
          return MINUTE;
        },
      });
      target.act = () => {
        write(m, how);
      };
      const older = call(m('a'));
      await flush();
      await source.release(0, succeed('stale'));
      expect(await older).toStrictEqual(ok('stale'));
      expect(m.peek('a')).toStrictEqual(after(how));
    }
  });

  it('[MHD-19] a write during a refresh over a live entry keeps the refresh out of the cache', async () => {
    for (const how of WRITES) {
      const source = held();
      const m = memo(source.factory, { key: id });
      m.set('a', 'live');
      const refreshed = call(m.refresh('a'));
      await flush();
      write(m, how);
      await source.release(0, succeed('stale'));
      expect(await refreshed).toStrictEqual(ok('stale'));
      expect(m.peek('a')).toStrictEqual(after(how));
    }
  });

  it('[MHD-20] a refresh makes an older shared load outdated', async () => {
    for (const firstToEnd of ['older', 'refresh'] as const) {
      const source = held();
      const m = memo(source.factory, { key: id });
      const older = call(m('a'));
      await flush();
      const refreshed = call(m.refresh('a'));
      await flush();
      if (firstToEnd === 'older') {
        await source.release(0, succeed('old'));
        expect(m.peek('a')).toBe(undefined);
        await source.release(1, succeed('new'));
      } else {
        await source.release(1, succeed('new'));
        await source.release(0, succeed('old'));
      }
      expect([await older, await refreshed]).toStrictEqual([ok('old'), ok('new')]);
      expect(m.peek('a')).toStrictEqual(ok('new'));
    }
  });

  it('[MHD-33] an eviction by capacity does not stop a refresh from storing', async () => {
    for (const entry of ['missing', 'live'] as const) {
      const source = held();
      const m = memo(source.factory, { key: id, capacity: 1 });
      if (entry === 'live') m.set('a', 'old');
      const refreshed = call(m.refresh('a'));
      await flush();
      m.set('b', 'bee');
      await source.release(0, succeed('new'));
      expect(await refreshed).toStrictEqual(ok('new'));
      expect([m.peek('a'), m.peek('b'), m.size]).toStrictEqual([ok('new'), undefined, 1]);
    }
    const source = held();
    const m = memo(source.factory, { key: id, capacity: 1 });
    const refreshed = call(m.refresh('a'));
    await flush();
    m.set('a', 'written');
    await source.release(0, succeed('new'));
    expect(await refreshed).toStrictEqual(ok('new'));
    expect(m.peek('a')).toStrictEqual(ok('written'));
  });

  it('[MHD-34] a refresh that stores nothing evicts no other live entry', async () => {
    for (const ending of ['zero ttl', 'aborted', 'defect'] as const) {
      const source = held();
      const m = memo(source.factory, { key: id, ttl: zeroFor, capacity: 1 });
      m.set('a', 'kept');
      const pending = start(m.refresh('b'));
      await flush();
      expect(m.peek('a')).toStrictEqual(ok('kept'));
      if (ending === 'aborted') pending.abort('gone');
      else await source.release(0, ending === 'defect' ? blow(new Error('x')) : succeed('zero'));
      await pending.done;
      expect([m.peek('a'), m.peek('b'), m.size]).toStrictEqual([ok('kept'), undefined, 1]);
    }
  });
});
