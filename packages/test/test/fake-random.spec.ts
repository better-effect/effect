import { op, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { assertOk, fakeRandom } from '../src/index.ts';
import type { FakeRandomOptions } from '../src/index.ts';
import { expectRangeError, trapped } from './support/id-source-contract.ts';
import { thrownBy } from './support/thrown-by.ts';

const SEED_MESSAGE = 'fakeRandom: seed must be a string or a finite number, got ';

const EXAMPLE_SEEDS: readonly (string | number)[] = [
  '',
  'a',
  'b',
  '1234a',
  '1234b',
  '1234ab',
  '1234ac',
  '1234abc',
  '1234abd',
  '\u{1F600}',
  '\u{1F601}',
  '\u{1F400}',
  12_345,
  67_890,
];

const BAD_SEEDS: readonly (readonly [unknown, string])[] = [
  [Number.NaN, 'NaN'],
  [Number.POSITIVE_INFINITY, 'Infinity'],
  [Number.NEGATIVE_INFINITY, '-Infinity'],
  [{}, 'object'],
  [undefined, 'undefined'],
  [1n, 'bigint'],
];

const flips = op('flips')(
  async (ctx) => await Promise.resolve([ctx.random(), ctx.random(), ctx.random()]),
);

const pair = op('pair')(async (ctx) => await Promise.resolve([ctx.random(), ctx.random()]));

function drawMany(next: () => number, count: number): readonly number[] {
  return Array.from({ length: count }, () => next());
}

const isFraction = (value: unknown): boolean =>
  typeof value === 'number' && value >= 0 && value < 1;

const runFlips = async (seed: string | number): Promise<readonly number[]> =>
  assertOk(await run(flips, {}, { random: fakeRandom({ seed }) }));

const runPair = async (random: () => number): Promise<readonly number[]> =>
  assertOk(await run(pair, {}, { random }));

describe('test/fake-random', () => {
  it('[B-Random-coreother04-01] two runs with one seed draw the same numbers, and another seed draws others', async () => {
    for (const seed of ['shuffle-seed', 12_345]) {
      expect(await runFlips(seed)).toStrictEqual(await runFlips(seed));
    }
    expect(await runFlips(12_345)).not.toStrictEqual(await runFlips(67_890));
  });

  it('[B-Random-coreother04-02] these 14 example seeds give 14 different sequences', () => {
    const sequences = EXAMPLE_SEEDS.map((seed) => drawMany(fakeRandom({ seed }), 5));
    expect(new Set(sequences.map((draws) => JSON.stringify(draws))).size).toBe(14);
  });

  it('[B-Random-coreother04-03] a new generator starts again, and a shared one continues', async () => {
    const first = await runPair(fakeRandom({ seed: 'pair' }));
    expect(await runPair(fakeRandom({ seed: 'pair' }))).toStrictEqual(first);
    expect(new Set(first).size).toBe(2);
    const shared = fakeRandom({ seed: 'pair' });
    expect(await runPair(shared)).toStrictEqual(first);
    expect(await runPair(shared)).toStrictEqual(drawMany(fakeRandom({ seed: 'pair' }), 4).slice(2));
  });

  it('[FR-01] each of 10 000 draws is a number in [0, 1)', () => {
    const draws = drawMany(fakeRandom({ seed: 'range' }), 10_000);
    expect(draws).toHaveLength(10_000);
    expect(draws.filter((draw) => !isFraction(draw))).toStrictEqual([]);
  });

  it('[FR-02] a number seed is read as its text', () => {
    expect(drawMany(fakeRandom({ seed: 1 }), 5)).toStrictEqual(
      drawMany(fakeRandom({ seed: '1' }), 5),
    );
    expect(drawMany(fakeRandom({ seed: -0.5 }), 5)).toStrictEqual(
      drawMany(fakeRandom({ seed: '-0.5' }), 5),
    );
  });

  it('[FR-03] a bad seed is a RangeError that names it, and a proxy seed runs no trap', async () => {
    for (const [seed, shown] of BAD_SEEDS) {
      await expectRangeError(
        () => Reflect.apply(fakeRandom, undefined, [{ seed }]),
        `${SEED_MESSAGE}${shown}`,
      );
    }
    const traps: string[] = [];
    const proxy = trapped({}, traps);
    await expectRangeError(
      () => Reflect.apply(fakeRandom, undefined, [{ seed: proxy }]),
      `${SEED_MESSAGE}object`,
    );
    expect(traps).toStrictEqual([]);
  });

  it('[FR-04] the seed is read once, and an error of its getter leaves fakeRandom unchanged', async () => {
    let reads = 0;
    const options: FakeRandomOptions = {
      get seed(): string {
        reads += 1;
        return 'once';
      },
    };
    const next = fakeRandom(options);
    expect(drawMany(next, 5)).toStrictEqual(drawMany(fakeRandom({ seed: 'once' }), 5));
    expect(reads).toBe(1);
    const broken = new Error('the seed getter broke');
    const hostile: FakeRandomOptions = {
      get seed(): string {
        return throwNow(broken);
      },
    };
    expect(await thrownBy(() => fakeRandom(hostile))).toBe(broken);
  });

  it('[FR-05] the draws repeat and do not use Math.random', async () => {
    const first = drawMany(fakeRandom({ seed: 'checkout' }), 1000);
    expect(drawMany(fakeRandom({ seed: 'checkout' }), 1000)).toStrictEqual(first);
    const platformRandom = Math.random;
    Reflect.set(Math, 'random', () => throwNow(new Error('Math.random ran')));
    try {
      expect(drawMany(fakeRandom({ seed: 'checkout' }), 1000)).toStrictEqual(first);
      expect(await runFlips('checkout')).toStrictEqual(first.slice(0, 3));
    } finally {
      Reflect.set(Math, 'random', platformRandom);
    }
  });
});
