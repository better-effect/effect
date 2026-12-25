import { notImplemented } from '@better-effect/kernel';
import type { IdSource } from '@better-effect/core';

/**
 * The options of `fakeIds`: the seed that decides the values.
 *
 * @see https://better-effect.dev/api/test/FakeIdsOptions
 */
export interface FakeIdsOptions {
  readonly seed: number;
}

/**
 * Makes an `IdSource` for tests: the same seed gives the same values in the same order.
 *
 * @see https://better-effect.dev/api/test/fakeIds
 */
export function fakeIds(options: FakeIdsOptions): IdSource {
  Reflect.get(options, 'seed');
  return notImplemented();
}
