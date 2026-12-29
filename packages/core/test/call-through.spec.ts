import { describe, expect, it } from '@rstest/core';
import { NamedError, err, map, mapError, ok, op, orElse, recover, run, tap } from '../src/index.ts';
import type { Op } from '../src/index.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';

class NotFound extends NamedError('NotFound') {}

const returns = <A>(value: A): Op<A> => op('returns')(async () => Promise.resolve(value));

async function kernelSignal(): Promise<AbortSignal> {
  const seen = deferred<AbortSignal>();
  await run(
    op('call-through-signal')(async (ctx) => {
      seen.resolve(ctx.signal);
      return Promise.resolve();
    }),
    {},
  );
  return seen.promise;
}

interface Wiring {
  readonly tag: string;
}

interface Row {
  readonly name: string;
  readonly fails: boolean;
  readonly wrap: (
    inner: Op<number, NotFound, { readonly tag: string }>,
  ) => Op<number, NotFound, { readonly tag: string }>;
}

const ROWS: readonly Row[] = [
  { name: 'map', fails: false, wrap: (inner) => map(inner, (value) => value + 1) },
  { name: 'mapError', fails: true, wrap: (inner) => mapError(inner, (error) => error) },
  { name: 'tap', fails: false, wrap: (inner) => tap(inner, () => undefined) },
  { name: 'orElse', fails: true, wrap: (inner) => orElse(inner, () => returns(0)) },
  { name: 'recover', fails: true, wrap: (inner) => recover(inner, { NotFound: () => 0 }) },
];

interface Call {
  readonly options: object | undefined;
  readonly argumentCount: number;
  readonly readsAtStart: number;
}

function recordingInner(fails: boolean, reads: () => number) {
  const calls: Call[] = [];
  const inner = asOp<number, NotFound, { readonly tag: string }>(
    async (options, ...legacy: unknown[]) => {
      calls.push({ options, argumentCount: 1 + legacy.length, readsAtStart: reads() });
      return Promise.resolve(fails ? err(new NotFound()) : ok(1));
    },
  );
  return { inner, calls };
}

describe('core/call-through', () => {
  it.each(ROWS)("$name hands its caller's call object to the inner op", async (row) => {
    const seen: unknown[] = [];
    const argumentCounts: number[] = [];
    const inner = asOp<number, NotFound, { readonly tag: string }>(
      async (options, ...legacy: unknown[]) => {
        seen.push(options);
        argumentCounts.push(1 + legacy.length);
        return Promise.resolve(row.fails ? err(new NotFound()) : ok(1));
      },
    );
    const deps: Wiring = { tag: 'deps' };
    const options = {
      signal: await kernelSignal(),
      clock: manualClock(),
      random: () => 0.5,
      attempt: 3,
      waitUntil: () => undefined,
      shutdown: await kernelSignal(),
      detachGraceMs: 5,
      deps,
    };
    await callWith(row.wrap(inner), options);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(options);
    expect(argumentCounts).toStrictEqual([1]);
  });

  it.each(ROWS)(
    '[PC-053:08] $name hands on the call object of a changing deps getter',
    async (row) => {
      let reads = 0;
      const options = Object.defineProperty({}, 'deps', {
        enumerable: true,
        get: () => {
          reads += 1;
          return { tag: `read ${String(reads)}` };
        },
      });
      const { inner, calls } = recordingInner(row.fails, () => reads);
      await callWith(row.wrap(inner), options);
      expect(calls.map((call) => call.argumentCount)).toStrictEqual([1]);
      expect(calls[0]?.options).toBe(options);
      expect(calls[0]?.readsAtStart).toBeLessThanOrEqual(1);
    },
  );

  it.each(ROWS)(
    '[CTH-01] $name gives the inner op empty deps for a call with none',
    async (row) => {
      const { inner, calls } = recordingInner(row.fails, () => 0);
      await callWith(row.wrap(inner), { attempt: 2 });
      expect(calls.map((call) => call.argumentCount)).toStrictEqual([1]);
      expect(Reflect.get(calls[0]?.options ?? {}, 'deps')).toStrictEqual({});
    },
  );

  it.each(ROWS)('[PC-053:09] $name reads a deps getter that gives nothing once', async (row) => {
    let reads = 0;
    const options = Object.defineProperty({}, 'deps', {
      enumerable: true,
      get: () => {
        reads += 1;
        return reads === 1 ? undefined : throwNow(new Error('second read'));
      },
    });
    const { inner, calls } = recordingInner(row.fails, () => reads);
    await callWith(row.wrap(inner), options);
    expect(reads).toBe(1);
    expect(Reflect.get(calls[0]?.options ?? {}, 'deps')).toStrictEqual({});
  });
});
