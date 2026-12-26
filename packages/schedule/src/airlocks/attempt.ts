import { airlock } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';

export const captureOp: Airlock<unknown> = Object.freeze(
  airlock({ classify: (thrown: unknown): unknown => thrown, retryOnError: false }),
);
