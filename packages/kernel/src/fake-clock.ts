import { NamedError } from './named-error.ts';
import type { Clock } from './types.ts';

/** Default start reading of a fake clock: the Unix epoch. */
export const DEFAULT_FAKE_CLOCK_START = 0;

export interface FakeClockOptions {
  readonly now?: number;
  readonly sleep?: 'virtual' | 'real';
}

export interface FakeClock extends Clock {
  monotonic(): number;
  advance(ms: number): Promise<void>;
  set(time: number): Promise<void>;
  readonly pending: readonly number[];
}

class NotImplementedError extends NamedError('NotImplementedError') {}

export const fakeClock: (options?: FakeClockOptions) => FakeClock = () => {
  throw new NotImplementedError({ message: 'not implemented' });
};
