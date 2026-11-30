/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */

/** Statistics of one measured series (migration-automatic section 7.6). */
export interface Series {
  /** Number of values. */
  readonly n: number;
  readonly median: number;
  /** 95th percentile, nearest rank. */
  readonly p95: number;
  /** Median absolute deviation from the median. */
  readonly mad: number;
  /** Population standard deviation divided by the mean (0 when the mean is 0). */
  readonly cv: number;
  /** True when `cv` is above `NOISE_CV`. */
  readonly noisy: boolean;
  readonly unit: string;
}

/** A series with a coefficient of variation above this is noisy (5 %). */
export const NOISE_CV = 0.05;

/** How many times a noisy series is measured again before it is marked noisy. */
export const MAX_RERUNS = 2;

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Statistics of `values` in `unit`; an empty list throws a `RangeError`. */
export function series(_values: readonly number[], _unit: string): Series {
  return notImplemented();
}
