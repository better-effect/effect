import { describe, expect, it } from '@rstest/core';
import { NamedError, err, map, mapError, ok, op, orElse, recover, run, tap } from '../src/index.ts';
import type { Op } from '../src/index.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { asOp, callWith } from '../../kernel/test/support/call.ts';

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
});
