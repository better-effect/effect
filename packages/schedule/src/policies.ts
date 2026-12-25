import { notImplemented } from '@better-effect/kernel';
import type { Policy } from '@better-effect/kernel';

/** The growth factor of `exponential` when the options name none: each wait is twice the one before. @see https://better-effect.dev/api/schedule/DEFAULT_EXPONENTIAL_FACTOR */
export const DEFAULT_EXPONENTIAL_FACTOR = 2;
/** The longest wait of `exponential` when the options name none: `Infinity`, so there is no cap. @see https://better-effect.dev/api/schedule/DEFAULT_EXPONENTIAL_MAX_DELAY */
export const DEFAULT_EXPONENTIAL_MAX_DELAY: number = Number.POSITIVE_INFINITY;
/** Options of `exponential`: the first wait, the growth factor and the longest wait. @see https://better-effect.dev/api/schedule/ExponentialOptions */
export interface ExponentialOptions {
  readonly base: number;
  readonly factor?: number;
  readonly maxDelay?: number;
}
/** A deprecated band of multipliers for `jitter`, kept so that migrated Effect code keeps its spread. @see https://better-effect.dev/api/schedule/JitterRange */
export interface JitterRange {
  readonly min: number;
  readonly max: number;
}
/** A policy whose wait grows by a factor at each attempt, up to a longest wait. @see https://better-effect.dev/api/schedule/exponential */
export const exponential: (options: ExponentialOptions) => Policy = notImplemented;
/** Wraps a policy so that each wait becomes a random part of it (full jitter). @see https://better-effect.dev/api/schedule/jitter */
export const jitter: <E, A>(policy: Policy<E, A>, range?: JitterRange) => Policy<E, A> =
  notImplemented;
/** Wraps a policy so that it stops once the run has lasted longer than a limit. @see https://better-effect.dev/api/schedule/maxElapsed */
export const maxElapsed: <E, A>(policy: Policy<E, A>, ms: number) => Policy<E, A> = notImplemented;
