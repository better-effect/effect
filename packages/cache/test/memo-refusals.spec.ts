import { getEventListeners } from 'node:events';
import { op, run, scope } from '@better-effect/core';
import type { Op, Result, RunContext } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { always, call, flush, loader, succeed, throwNow } from './support/ops.ts';

const HOUR_MS = 60 * 60 * 1000;
const CALLER_ATTEMPT = 3;
const CALLER_RANDOM = 0.25;

function id<K extends string>(key: K): K {
  return key;
}

function withInFlight(value: unknown): { key: typeof id } {
  const options = { key: id };
  Reflect.set(options, 'inFlight', value);
  return options;
}

function refusedInFlight(got: string): TypeError {
  return new TypeError(`memo: inFlight must be 'share' or 'separate', got ${got}`);
}

describe('cache/memo-refusals', () => {
  it('[s2-only] [regression] a bad capacity is refused with the capacity in the message', () => {
    const source = loader<string, number, never>(always(succeed(1)));
    expect(() => memo(source.factory, { key: id, capacity: 0 })).toThrow(
      new RangeError('memo: capacity must be a positive integer, got 0'),
    );
    expect(() => memo(source.factory, { key: id, capacity: 2.5 })).toThrow(
      new RangeError('memo: capacity must be a positive integer, got 2.5'),
    );
    expect(() => memo(source.factory, { key: id, capacity: Number.NaN })).toThrow(
      new RangeError('memo: capacity must be a positive integer, got NaN'),
    );
  });

  it('[V-16] an inFlight value outside the union is a TypeError that names it', () => {
    const source = loader<string, number, never>(always(succeed(1)));
    const rows: readonly (readonly [unknown, string])[] = [
      ['both', "'both'"],
      ['', "''"],
      ['Share', "'Share'"],
      [42, '42'],
      [true, 'boolean'],
      [null, 'null'],
      [{}, 'object'],
      [() => 'share', 'function'],
      [Symbol('x'), 'symbol'],
      [1n, 'bigint'],
    ];
    for (const [value, got] of rows) {
      const build = (): unknown => memo(source.factory, withInFlight(value));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(refusedInFlight(got));
    }
    expect(source.loads).toStrictEqual([]);
  });

  it('[V-16] an inFlight object whose toString or toPrimitive throws still gives the same TypeError', () => {
    const source = loader<string, number, never>(always(succeed(1)));
    const hostile: readonly object[] = [
      { toString: () => throwNow(new Error('toString ran')) },
      { [Symbol.toPrimitive]: () => throwNow(new Error('toPrimitive ran')) },
    ];
    for (const value of hostile) {
      const build = (): unknown => memo(source.factory, withInFlight(value));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(refusedInFlight('object'));
    }
  });

  it('[V-16] [regression] an undefined inFlight is the default share', async () => {
    const clock = fakeClock();
    const source = loader<string, number, never>(always(succeed(1, HOUR_MS)));
    const memoized = memo(source.factory, withInFlight(undefined));
    const both = [call(memoized('k'), { clock }), call(memoized('k'), { clock })];
    await flush();
    expect(source.loads).toHaveLength(1);
    await clock.advance(HOUR_MS);
    await Promise.all(both);
  });

  it('[s2-only] [regression] a call with an aborted signal ends aborted with that reason and loads nothing', async () => {
    const source = loader<string, number, never>(always(succeed(1)));
    const memoized = memo(source.factory, { key: id });
    expect(await call(memoized('k'), { signal: AbortSignal.abort('early') })).toStrictEqual({
      kind: 'aborted',
      reason: 'early',
    });
    expect(source.loads).toStrictEqual([]);
  });

  it('[s2-only] [regression] a factory that throws before it returns an op ends every call as that defect', async () => {
    const boom = new Error('factory boom');
    let calls = 0;
    for (const inFlight of ['share', 'separate'] as const) {
      const memoized = memo(
        (): Op<number> => {
          calls += 1;
          return throwNow(boom);
        },
        { inFlight },
      );
      for (const outcome of [await call(memoized()), await call(memoized())]) {
        expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(boom);
      }
    }
    expect(calls).toBe(4);
  });

  it('[s2-only] [regression] a ttl that throws makes a defect and stores nothing when loads are not shared', async () => {
    const boom = new Error('ttl boom');
    const source = loader<string, number, never>(always(succeed(1)));
    const memoized = memo(source.factory, {
      key: id,
      inFlight: 'separate',
      ttl: () => throwNow(boom),
    });
    const outcome = await call(memoized('k'));
    expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(boom);
    expect(await call(memoized('k'))).toStrictEqual(outcome);
    expect(source.loads).toHaveLength(2);
  });

  it('[s2-only] [regression] a shared load runs on its own attempt and the starter random; an unshared one keeps the caller attempt', async () => {
    const seen: (readonly [number, number])[] = [];
    const reading = (): Op<string> =>
      op('reading')(async (ctx) => {
        seen.push([ctx.attempt, ctx.random()]);
        return Promise.resolve('read');
      });
    const caller: RunContext = { attempt: CALLER_ATTEMPT, random: () => CALLER_RANDOM };
    const read = { kind: 'ok', value: 'read' };
    expect(await run(memo(reading)(), {}, caller)).toStrictEqual(read);
    expect(await run(memo(reading, { inFlight: 'separate' })(), {}, caller)).toStrictEqual(read);
    expect(seen).toStrictEqual([
      [1, CALLER_RANDOM],
      [CALLER_ATTEMPT, CALLER_RANDOM],
    ]);
  });

  it('[s2-only] [regression] when every waiter has aborted the load signal carries the last reason', async () => {
    const clock = fakeClock();
    const signals: AbortSignal[] = [];
    const watching = (): Op<string> =>
      op('watching')(async (ctx) => {
        signals.push(ctx.signal);
        await ctx.sleep(HOUR_MS, { signal: ctx.signal });
        return 'late';
      });
    const memoized = memo(watching);
    const outcomes = await run(
      scope(
        async (s) => {
          const first = s.spawn(memoized());
          const second = s.spawn(memoized());
          await flush();
          first.abort('first');
          await flush();
          expect(signals[0]?.aborted).toBe(false);
          second.abort('second');
          await flush();
          expect(signals[0]?.reason).toBe('second');
          return [await first.done, await second.done];
        },
        { onExit: 'join' },
      ),
      {},
      { clock },
    );
    expect(outcomes).toStrictEqual({
      kind: 'ok',
      value: [
        { kind: 'aborted', reason: 'first' },
        { kind: 'aborted', reason: 'second' },
      ],
    });
  });

  it('[s2-only] [regression] an unshared call aborted while it loads ends aborted and stores nothing', async () => {
    const clock = fakeClock();
    const source = loader<string, string, never>(always(succeed('slow', HOUR_MS)));
    const memoized = memo(source.factory, { key: id, inFlight: 'separate' });
    const aborted = await run(
      scope(
        async (s) => {
          const running = s.spawn(memoized('k'));
          await flush();
          running.abort('stop');
          return running.done;
        },
        { onExit: 'join' },
      ),
      {},
      { clock },
    );
    expect(aborted).toStrictEqual({ kind: 'ok', value: { kind: 'aborted', reason: 'stop' } });
    const next = call(memoized('k'), { clock });
    await flush();
    await clock.advance(HOUR_MS);
    expect(await next).toStrictEqual({ kind: 'ok', value: 'slow' });
    expect(source.loads).toHaveLength(2);
  });

  it('[s2-only] [regression] a finished call leaves no abort listener on its signal', async () => {
    const source = loader<string, number, never>(always(succeed(1)));
    const memoized = memo(source.factory, { key: id });
    const watched: AbortSignal[] = [];
    const watching =
      (key: string): Op<number> =>
      async (deps: object, ctx?: RunContext): Promise<Result<number, never>> => {
        if (ctx?.signal !== undefined) watched.push(ctx.signal);
        return memoized(key)(deps, ctx);
      };
    const outcome = await run(
      scope(async (s) => [await s.spawn(watching('k')).done, await s.spawn(watching('k')).done], {
        onExit: 'join',
      }),
    );
    expect(outcome.kind).toBe('ok');
    expect(watched).toHaveLength(2);
    for (const signal of watched) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it('[s2-only] [regression] a result whose ttl call aborts the last waiter is still stored', async () => {
    const source = loader<string, number, never>(always(succeed(1)));
    const stop: { abort: (reason: unknown) => void } = { abort: () => undefined };
    const memoized = memo(source.factory, {
      key: id,
      ttl: () => {
        stop.abort('mid');
        return HOUR_MS;
      },
    });
    const ended = await run(
      scope(
        async (s) => {
          const caller = s.spawn(memoized('k'));
          stop.abort = (reason) => {
            caller.abort(reason);
          };
          return caller.done;
        },
        { onExit: 'join' },
      ),
    );
    expect(ended.kind).toBe('ok');
    expect(await call(memoized('k'))).toStrictEqual({ kind: 'ok', value: 1 });
    expect(source.loads).toHaveLength(1);
  });
});
