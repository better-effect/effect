import { notImplemented } from '@better-effect/kernel';

/**
 * The options of `fakeRandom`: the seed that selects the sequence.
 *
 * @see https://better-effect.dev/api/test/FakeRandomOptions
 */
export interface FakeRandomOptions {
  readonly seed: string | number;
}

/**
 * Makes a repeatable random source for the `random` run option; not for security.
 *
 * @see https://better-effect.dev/api/test/fakeRandom
 */
export const fakeRandom: (options: FakeRandomOptions) => () => number = notImplemented;
