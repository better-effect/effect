import { run } from '@better-effect/core';
import { assertOk } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MEMO_CAPACITY, memo } from '../src/index.ts';
import { always, loader, succeed } from './support/ops.ts';

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].find(isCount) ?? 0;

const BAD_CAPACITIES: readonly (readonly [string, unknown])[] = Object.freeze([
  ['0', 0],
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['2n', 2n],
]);

const byID = (id: number): number => id;

function expectRefused(capacity: unknown): void {
  expect(Object.is(asCount(capacity), capacity)).toBe(true);
  const source = loader<number, number, never>(always(succeed(1)));
  const create = (): unknown => memo(source.factory, { key: byID, capacity: asCount(capacity) });
  expect(create).toThrow(RangeError);
  expect(create).toThrow(/capacity/u);
  expect(source.loads).toStrictEqual([]);
}

async function loadsAfterRevisit(capacity: number | undefined): Promise<number> {
  const source = loader<number, number, never>(always(succeed(1)));
  const options = capacity === undefined ? { key: byID } : { key: byID, capacity };
  const memoized = memo(source.factory, options);
  for (let id = 0; id <= DEFAULT_MEMO_CAPACITY; id += 1) {
    assertOk(await run(memoized(id)));
  }
  assertOk(await run(memoized(0)));
  return source.loads.length;
}

describe('[cache] memo capacity bounds', () => {
  for (const [name, capacity] of BAD_CAPACITIES) {
    it(`[PC-042:2] [regression] memo refuses capacity ${name} and loads nothing`, () => {
      expectRefused(capacity);
    });
  }

  it('[PC-042:5] [regression] memo accepts capacity 1 and loads once', async () => {
    const source = loader<number, number, never>(always(succeed(1)));
    const memoized = memo(source.factory, { key: byID, capacity: 1 });
    expect(assertOk(await run(memoized(7)))).toBe(1);
    expect(source.loads).toStrictEqual([7]);
  });

  it('[PC-042:6] memo accepts capacity Infinity and loads once', async () => {
    const source = loader<number, number, never>(always(succeed(1)));
    const memoized = memo(source.factory, { key: byID, capacity: Number.POSITIVE_INFINITY });
    expect(assertOk(await run(memoized(7)))).toBe(1);
    expect(source.loads).toStrictEqual([7]);
  });

  it('[PC-042:8] capacity Infinity keeps every key, so key 0 is not loaded again', async () => {
    expect(await loadsAfterRevisit(Number.POSITIVE_INFINITY)).toBe(DEFAULT_MEMO_CAPACITY + 1);
  });

  it('[PC-042:9] [regression] the default capacity evicts key 0, so it is loaded again', async () => {
    expect(await loadsAfterRevisit(undefined)).toBe(DEFAULT_MEMO_CAPACITY + 2);
  });
});
