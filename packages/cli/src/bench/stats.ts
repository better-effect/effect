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

function middle(sorted: readonly number[]): number {
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[half] ?? 0)
    : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2;
}

/** Statistics of `values` in `unit`; an empty list throws a `RangeError`. */
export function series(values: readonly number[], unit: string): Series {
  if (values.length === 0) throw new RangeError('series needs at least one value');
  const sorted = [...values].sort((a, b) => a - b);
  const median = middle(sorted);
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  const cv = mean === 0 ? 0 : Math.sqrt(variance) / mean;
  const rank = Math.max(1, Math.ceil(0.95 * sorted.length));
  return {
    n: values.length,
    median,
    p95: sorted[rank - 1] ?? median,
    mad: middle(sorted.map((value) => Math.abs(value - median)).sort((a, b) => a - b)),
    cv,
    noisy: cv > NOISE_CV,
    unit,
  };
}
