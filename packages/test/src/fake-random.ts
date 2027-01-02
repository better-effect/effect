import { panic } from '@better-effect/kernel';

const FNV_OFFSET_BASIS = 0x811c_9dc5;
const FNV_PRIME = 0x0100_0193;
const MULBERRY_INCREMENT = 0x6d2b_79f5;
const UINT32_RANGE = 2 ** 32;

/**
 * The options of `fakeRandom`: the seed that selects the sequence.
 *
 * @see https://better-effect.dev/api/test/FakeRandomOptions
 */
export interface FakeRandomOptions {
  readonly seed: string | number;
}

function seedText(seed: unknown): string {
  if (typeof seed === 'string') return seed;
  if (typeof seed === 'number' && Number.isFinite(seed)) return String(seed);
  const shown = typeof seed === 'number' ? String(seed) : typeof seed;
  return panic(
    new RangeError(`fakeRandom: seed must be a string or a finite number, got ${shown}`),
  );
}

function hashSeed(text: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME);
  }
  return hash >>> 0;
}

/**
 * Makes a repeatable random source for the `random` run option; not for security.
 *
 * @see https://better-effect.dev/api/test/fakeRandom
 */
export function fakeRandom(options: FakeRandomOptions): () => number {
  let state = hashSeed(seedText(options.seed));
  return () => {
    state = (state + MULBERRY_INCREMENT) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE;
  };
}
