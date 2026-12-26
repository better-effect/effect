/**
 * The plain JSON state of one `breaker`, as a store holds it.
 * @see https://better-effect.dev/api/schedule/BreakerRecord
 */
export interface BreakerRecord {
  readonly state: 'closed' | 'open' | 'half-open';
  readonly period: number;
  readonly failures: number;
  readonly openedAt: number;
  readonly successes: number;
  readonly trials: readonly number[];
}
