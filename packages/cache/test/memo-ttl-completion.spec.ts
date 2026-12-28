import type { Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { SECOND, failure, id } from './support/memo-fixtures.ts';
import type { Failure } from './support/memo-fixtures.ts';
import { always, call, failWith, flush, loader, succeed } from './support/ops.ts';
import { start } from './support/scoped-call.ts';

describe('cache/memo ttl at completion', () => {
  it('[B-Cache-coreconc01-07] [regression] a load that stores nothing evicts no live entry', async () => {
    const clock = fakeClock();
    let extraTtl = 0;
    const l = loader<string, number, never>(always(succeed(1)));
    const m = memo(l.factory, {
      key: id,
      capacity: 2,
      ttl: (_result: Result<number, never>, key: string) =>
        key === 'extra' ? extraTtl : Number.POSITIVE_INFINITY,
      clock,
    });
    for (const key of ['a', 'extra', 'b', 'a', 'b']) await call(m(key), { clock });
    expect(l.loads).toStrictEqual(['a', 'extra', 'b']);

    const reloading = memo(l.factory, {
      key: id,
      capacity: 2,
      ttl: (_result: Result<number, never>, key: string) =>
        key === 'extra' ? extraTtl : Number.POSITIVE_INFINITY,
      clock,
    });
    l.loads.length = 0;
    extraTtl = SECOND;
    for (const key of ['a', 'extra']) await call(reloading(key), { clock });
    await clock.advance(SECOND);
    extraTtl = 0;
    for (const key of ['extra', 'b', 'a', 'b']) await call(reloading(key), { clock });
    expect(l.loads).toStrictEqual(['a', 'extra', 'extra', 'b']);
  });

  it('[B-Effect-coreconc01-93] [regression] the ttl function decides once per completed load, never for a hit or an aborted run', async () => {
    const clock = fakeClock();
    const boom = failure(1);
    const asked: Result<number, Failure>[] = [];
    const l = loader<string, number, Failure>((_key, load) =>
      load === 1 ? failWith(boom) : succeed(load),
    );
    const m = memo(l.factory, {
      key: id,
      ttl: (result: Result<number, Failure>) => {
        asked.push(result);
        return result.kind === 'ok' ? SECOND : 0;
      },
      clock,
    });
    const outcomes = [];
    for (let calls = 0; calls < 3; calls += 1) outcomes.push(await call(m('k'), { clock }));
    await clock.advance(SECOND - 1);
    outcomes.push(await call(m('k'), { clock }));
    expect(asked).toHaveLength(2);
    await clock.advance(1);
    outcomes.push(await call(m('k'), { clock }));
    expect(outcomes).toStrictEqual([
      { kind: 'failure', error: boom },
      { kind: 'ok', value: 2 },
      { kind: 'ok', value: 2 },
      { kind: 'ok', value: 2 },
      { kind: 'ok', value: 3 },
    ]);
    expect(asked).toHaveLength(3);

    const slow = loader<string, number, Failure>(always(succeed(1, SECOND)));
    const aborted = memo(slow.factory, {
      key: id,
      ttl: (result: Result<number, Failure>) => asked.push(result),
    });
    const first = start(aborted('k'), { clock });
    await flush();
    first.abort('stop');
    expect((await first.done).kind).toBe('aborted');
    expect(asked).toHaveLength(3);
    const second = call(aborted('k'), { clock });
    await flush();
    await clock.advance(SECOND);
    expect(await second).toStrictEqual({ kind: 'ok', value: 1 });
    expect(slow.loads).toHaveLength(2);
  });

  it('[MTC-01] [regression] B-Effect-coreconc01-93: the ttl counts from the moment that the value is there', async () => {
    const clock = fakeClock();
    const l = loader<string, number, never>(always(succeed(1, 2 * SECOND)));
    const m = memo(l.factory, { key: id, ttl: () => SECOND, clock });
    const first = call(m('k'), { clock });
    await flush();
    await clock.advance(SECOND);
    const joined = call(m('k'), { clock });
    await flush();
    await clock.advance(SECOND);
    expect(await Promise.all([first, joined])).toStrictEqual([
      { kind: 'ok', value: 1 },
      { kind: 'ok', value: 1 },
    ]);
    await clock.advance(SECOND - 1);
    expect(await call(m('k'), { clock })).toStrictEqual({ kind: 'ok', value: 1 });
    expect(l.loads).toHaveLength(1);
  });
});
