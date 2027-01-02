import type { IdSource } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { fakeIds } from '../src/fake-ids.ts';
import { expectRangeError, trapped } from './support/id-source-contract.ts';
import { thrownBy } from './support/thrown-by.ts';

const SEED_MESSAGE = 'fakeIds: seed must be a safe integer, got ';

const BAD_SEEDS: readonly (readonly [unknown, string])[] = [
  [1.5, '1.5'],
  [Number.NaN, 'NaN'],
  [2 ** 53, '9007199254740992'],
  ['1', '"1"'],
];

function mixedSeries(source: IdSource): readonly unknown[] {
  return [
    source.randomUUID(),
    source.randomBytes(5),
    source.randomUUID(),
    source.randomBytes(0),
    source.randomBytes(16),
    source.randomUUID(),
  ];
}

const firstUUID = (seed: number): string => fakeIds({ seed }).randomUUID();

describe('test/fake-ids', () => {
  it('[FID-01] two sources with the same seed give the same values in the same order', () => {
    expect(mixedSeries(fakeIds({ seed: 1 }))).toStrictEqual(mixedSeries(fakeIds({ seed: 1 })));
  });

  it('[FID-02] another seed gives another first UUID and other first bytes', () => {
    expect(firstUUID(2)).not.toBe(firstUUID(1));
    const secondSeed = fakeIds({ seed: 2 }).randomBytes(16);
    const firstSeed = fakeIds({ seed: 1 }).randomBytes(16);
    expect(secondSeed).not.toStrictEqual(firstSeed);
    expect(secondSeed.some((byte, index) => byte !== firstSeed[index])).toBe(true);
  });

  it('[FID-03] a seed that is not a safe integer is a RangeError', async () => {
    for (const [seed, shown] of BAD_SEEDS) {
      await expectRangeError(
        () => Reflect.apply(fakeIds, undefined, [{ seed }]),
        `${SEED_MESSAGE}${shown}`,
      );
    }
  });

  it('[FID-04] a proxy as the seed is named by its type and runs no trap', async () => {
    const traps: string[] = [];
    const seed = trapped({}, traps);
    await expectRangeError(
      () => Reflect.apply(fakeIds, undefined, [{ seed }]),
      `${SEED_MESSAGE}object`,
    );
    expect(traps).toStrictEqual([]);
  });

  it('[FID-05] zero, negative and very large seeds are valid and give different values', () => {
    const edges = [0, -1, Number.MAX_SAFE_INTEGER].map((seed) => firstUUID(seed));
    expect(new Set(edges).size).toBe(3);
    expect(firstUUID(2 ** 32 + 1)).not.toBe(firstUUID(1));
  });

  it('[FID-06] the seed is read once, also when the source is used later', () => {
    let reads = 0;
    const options = {
      get seed(): number {
        reads += 1;
        return 1;
      },
    };
    mixedSeries(fakeIds(options));
    expect(reads).toBe(1);
  });

  it('[FID-07] a later change of the options does not change the values', () => {
    const options = { seed: 1 };
    const source = fakeIds(options);
    options.seed = 2;
    expect(mixedSeries(source)).toStrictEqual(mixedSeries(fakeIds({ seed: 1 })));
  });

  it('[FID-08] an error of the seed getter leaves fakeIds unchanged', async () => {
    const broken = new Error('the seed getter broke');
    const options = {
      get seed(): number {
        return throwNow(broken);
      },
    };
    expect(await thrownBy(() => fakeIds(options))).toBe(broken);
  });
});
