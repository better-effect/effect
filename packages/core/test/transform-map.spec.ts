/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { map, mapError, orElse, tap } from '../src/transform.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, spy } from '../../kernel/test/support/ops.ts';
import { returns, failsWith } from './support/transform.ts';

describe('core/transform', () => {
  it('[B-Effect-coreconc02-03] map turns the value of a successful op', async () => {
    const f = spy((n: number) => n * 2);
    const result = await run(map(returns(5), f.fn), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 10 });
    expect(f.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc02-03] map after a delay on the manual clock', async () => {
    const clock = manualClock();
    const f = spy((n: number) => n + 5);
    const source = op('source')(async ({ sleep }) => {
      await sleep(1);
      return 10;
    });
    const pending = run(map(source, f.fn), {}, { clock });
    await flush();
    expect(f.calls).toHaveLength(0);
    await clock.advance(1);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 15 });
    expect(f.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc02-03] map is skipped for a typed failure', async () => {
    const f = spy((n: never) => n);
    const result = await run(map(failsWith('error'), f.fn), {});
    expect(result).toStrictEqual({ kind: 'failure', error: 'error' });
    expect(f.calls).toHaveLength(0);
  });

  const failure = { name: 'Carried' };
  it('[B-Effect-coreconc02-03] map is skipped for a typed failure object and keeps its identity', async () => {
    const f = spy((n: never) => n);
    const result = await run(map(failsWith(failure), f.fn), {});
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
    expect(f.calls).toHaveLength(0);
  });

  interface Seen {
    readonly args: number;
    readonly self: unknown;
    readonly extras: readonly unknown[];
  }
  const arityRows = ['map/0', 'map/3', 'tap/2', 'mapError/2', 'orElse/4'] as const;
  for (const row of arityRows) {
    it(`[B-Effect-coreconc01-85] callbacks receive exactly one argument and no receiver (${row})`, async () => {
      const seen: Seen[] = [];
      let succeeded: boolean;
      switch (row) {
        case 'map/0':
          succeeded =
            (
              await run(
                map(returns(7), function (this: unknown) {
                  seen.push({ args: arguments.length, self: this, extras: [] });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'map/3':
          succeeded =
            (
              await run(
                map(returns(7), function (this: unknown, _a: number, b?: unknown, c?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b, c],
                  });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'tap/2':
          succeeded =
            (
              await run(
                tap(returns(7), function (this: unknown, _a: number, b?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b],
                  });
                  return 1;
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'mapError/2':
          succeeded =
            (
              await run(
                mapError(failsWith('x'), function (this: unknown, _a: string, b?: unknown) {
                  seen.push({
                    args: arguments.length,
                    self: this,
                    extras: [b],
                  });
                  return 'y';
                }),
                {},
              )
            ).kind === 'ok';
          break;
        case 'orElse/4':
          succeeded =
            (
              await run(
                orElse(
                  failsWith('x'),
                  function (this: unknown, _a: string, b?: unknown, c?: unknown, d?: unknown) {
                    seen.push({
                      args: arguments.length,
                      self: this,
                      extras: [b, c, d],
                    });
                    return returns('y');
                  },
                ),
                {},
              )
            ).kind === 'ok';
          break;
      }
      expect(seen).toHaveLength(1);
      expect(seen[0]?.args).toBe(1);
      expect(seen[0]?.self).toBeUndefined();
      expect(seen[0]?.extras.every((extra) => extra === undefined)).toBe(true);
      expect(succeeded).toBe(row !== 'mapError/2');
    });
  }

  it('[B-Effect-coreconc02-03] a promise returned by a map callback is the value as is', async () => {
    const promise = Promise.resolve(99);
    const result = await run(
      map(returns(1), (): unknown => promise),
      {},
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : undefined).toBe(promise);
  });

  it('[B-Effect-coreconc02-03] a function returned by a map callback is not run as an op', async () => {
    const inner = spy(() => 'inner');
    const result = await run(
      map(returns(1), () => inner.fn),
      {},
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value : undefined).toBe(inner.fn);
    expect(inner.calls).toHaveLength(0);
  });
});
