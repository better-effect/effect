// fakeClock: a controllable Clock for tests. Stub: final signatures only (T-713 RED-SPEC).
import type { Clock } from '@better-effect/core';

/** Default start reading of a fake clock: the Unix epoch. */
export const DEFAULT_FAKE_CLOCK_START = 0;

export interface FakeClockOptions {
  readonly now?: number | Date;
  readonly sleep?: 'virtual' | 'real';
}

export interface FakeClock extends Clock {
  monotonic(): number;
  advance(ms: number): Promise<void>;
  set(time: number | Date): Promise<void>;
  readonly pending: readonly number[];
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- stub: the signature is final, the body is GREEN's
export function fakeClock(_options?: FakeClockOptions): FakeClock {
  throw new Error('not implemented');
}
