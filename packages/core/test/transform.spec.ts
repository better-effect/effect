/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { map, mapError, tap } from '../src/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, spy } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { returns, failsWith } from './support/transform.ts';

describe('core/transform', () => {
  it('[B-Effect-coreconc02-04] mapError leaves a successful op alone', async () => {
    const g = spy((e: never) => e);
    const result = await run(mapError(returns(5), g.fn), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 5 });
    expect(g.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc02-04] mapError rewrites a typed failure', async () => {
    const g = spy((e: string) => e.toUpperCase());
    const result = await run(mapError(failsWith('original error'), g.fn), {});
    expect(result).toStrictEqual({ kind: 'failure', error: 'ORIGINAL ERROR' });
    expect(g.calls).toStrictEqual([['original error']]);
  });

  it('[B-Effect-coreconc02-04] mapError after a delay on the manual clock', async () => {
    const clock = manualClock();
    const source = op<{ errors: string }>('source')(async ({ sleep, fail }) => {
      await sleep(10);
      return fail('late');
    });
    const pending = run(
      mapError(source, (e) => 'wrapped:' + e),
      {},
      { clock },
    );
    await clock.advance(10);
    expect(await pending).toStrictEqual({ kind: 'failure', error: 'wrapped:late' });
  });

  const bothRows = [
    {
      source: 'returns 3',
      fCalls: 1,
      gCalls: 0,
      expected: { kind: 'ok', value: 6 },
    },
    {
      source: "fails with 'bad'",
      fCalls: 0,
      gCalls: 1,
      expected: { kind: 'failure', error: 'BAD' },
    },
  ] as const;
  for (const row of bothRows) {
    it(`[B-Effect-coreconc02-04] both sides combined run exactly one callback (${row.source})`, async () => {
      const f = spy((n: number) => n * 2);
      const g = spy((e: string) => e.toUpperCase());
      const source: Op<number, string> = row.gCalls === 1 ? failsWith('bad') : returns(3);
      const result = await run(map(mapError(source, g.fn), f.fn), {});
      expect(f.calls).toHaveLength(row.fCalls);
      expect(g.calls).toHaveLength(row.gCalls);
      expect(result).toStrictEqual(row.expected);
    });
  }

  it('[B-Effect-coreconc01-82] a per-tag tap recipe built on mapError runs only for its tag', async () => {
    class NotFound extends NamedError('A') {}
    class Denied extends NamedError('B') {}
    const seen: string[] = [];
    const recipe = <E>(sub: Op<never, E>): Op<never, E> =>
      mapError(sub, (e) => {
        if (typeof e === 'object' && e !== null && 'name' in e && e.name === 'A') {
          seen.push('A');
        }
        return e;
      });
    const notFound = new NotFound();
    const denied = new Denied();
    const first = await run(recipe(failsWith(notFound)), {});
    expect(seen).toStrictEqual(['A']);
    expect(first.kind === 'failure' ? first.error : undefined).toBe(notFound);
    const second = await run(recipe(failsWith(denied)), {});
    expect(seen).toStrictEqual(['A']);
    expect(second.kind === 'failure' ? second.error : undefined).toBe(denied);
    const third = await run(recipe(failsWith('untagged')), {});
    expect(seen).toStrictEqual(['A']);
    expect(third).toStrictEqual({ kind: 'failure', error: 'untagged' });
  });

  it('[B-Result-coreother04-06] tap observes the value once and passes it on', async () => {
    const f = spy<[string], string>(() => 'ignored');
    const result = await run(tap(returns('v'), f.fn), {});
    expect(f.calls).toStrictEqual([['v']]);
    expect(result).toStrictEqual({ kind: 'ok', value: 'v' });
  });

  it('[B-Result-coreother04-06] tap waits for an asynchronous callback before the value passes on', async () => {
    const gate = deferred<undefined>();
    const pending = run(
      tap(returns('v'), () => gate.promise),
      {},
    );
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'v' });
  });

  it('[B-Result-coreother04-06] tap is not called for a typed failure', async () => {
    const f = spy<[never], number>(() => 1);
    const result = await run(tap(failsWith('nope'), f.fn), {});
    expect(f.calls).toHaveLength(0);
    expect(result).toStrictEqual({ kind: 'failure', error: 'nope' });
  });
});
