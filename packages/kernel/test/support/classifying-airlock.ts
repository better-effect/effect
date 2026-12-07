import { airlock } from '../../src/airlock.ts';
import type { Airlock } from '../../src/airlock.ts';

export function classifyingAirlock<E>(classify: (thrown: unknown) => E): Airlock<E> {
  return airlock({ classify });
}
