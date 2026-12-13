import { run } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import { always, loader, succeed } from './support/ops.ts';

const byId = (id: number): number => id;

describe('cache/memo options are read once at the call (PC-019)', () => {
  it('[PC-019:4] [regression] memo keeps the key it was called with', async () => {
    const source = loader<number, number, never>(always(succeed(1)));
    const options = { key: byId };
    const memoized = memo(source.factory, options);
    let next = 0;
    Reflect.set(options, 'key', () => {
      next += 1;
      return next;
    });
    expectOk(await run(memoized(7)));
    expectOk(await run(memoized(7)));
    expect(source.loads).toStrictEqual([7]);
  });

  it('[PC-019:4] [regression] memo keeps the capacity it was called with', async () => {
    const source = loader<number, number, never>(always(succeed(1)));
    const options = { key: byId, capacity: 1 };
    const memoized = memo(source.factory, options);
    Reflect.set(options, 'capacity', 100);
    for (const id of [1, 2, 1]) {
      expectOk(await run(memoized(id)));
    }
    expect(source.loads).toStrictEqual([1, 2, 1]);
  });
});
