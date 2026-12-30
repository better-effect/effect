import { panic } from '@better-effect/core';
import type { Policy } from '@better-effect/kernel';
import { isNonNegativeFinite } from '@better-effect/kernel/guards';

const INVALID_BASE_MESSAGE = 'exponential needs a finite base above 0 milliseconds';
const INVALID_FACTOR_MESSAGE = 'exponential needs a finite factor of 1 or more';
const INVALID_MAX_DELAY_MESSAGE = 'exponential needs a maxDelay of 0 or more milliseconds';
const INVALID_MAX_ELAPSED_MESSAGE = 'maxElapsed needs a limit of 0 or more milliseconds';
const INVALID_JITTER_RANGE_MESSAGE =
  'jitter needs a finite min of 0 or more and a finite max that is not below min';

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

const FULL_JITTER: JitterRange = Object.freeze({ min: 0, max: 1 });

function isLimit(ms: number): boolean {
  return ms === Number.POSITIVE_INFINITY || isNonNegativeFinite(ms);
}

/** A policy whose wait grows by a factor at each attempt, up to a longest wait. @see https://better-effect.dev/api/schedule/exponential */
export function exponential(options: ExponentialOptions): Policy {
  const {
    base,
    factor = DEFAULT_EXPONENTIAL_FACTOR,
    maxDelay = DEFAULT_EXPONENTIAL_MAX_DELAY,
  } = options;
  if (!Number.isFinite(base) || base <= 0) return panic(new RangeError(INVALID_BASE_MESSAGE));
  if (!Number.isFinite(factor) || factor < 1) return panic(new RangeError(INVALID_FACTOR_MESSAGE));
  if (!isLimit(maxDelay)) return panic(new RangeError(INVALID_MAX_DELAY_MESSAGE));
  return ({ attempt }) => Math.min(maxDelay, base * factor ** (attempt - 1));
}

/** Wraps a policy so that each wait becomes a random part of it (full jitter). @see https://better-effect.dev/api/schedule/jitter */
export function jitter<E, A>(policy: Policy<E, A>, range?: JitterRange): Policy<E, A> {
  const { min, max } = range ?? FULL_JITTER;
  if (!isNonNegativeFinite(min) || !Number.isFinite(max) || max < min) {
    return panic(new RangeError(INVALID_JITTER_RANGE_MESSAGE));
  }
  return (info) => {
    const wait = policy(info);
    if (!isNonNegativeFinite(wait)) return wait;
    return Math.floor(wait * (min + info.random() * (max - min)));
  };
}

/** Wraps a policy so that it stops once the run has lasted longer than a limit. @see https://better-effect.dev/api/schedule/maxElapsed */
export function maxElapsed<E, A>(policy: Policy<E, A>, ms: number): Policy<E, A> {
  if (!isLimit(ms)) return panic(new RangeError(INVALID_MAX_ELAPSED_MESSAGE));
  return (info) => (info.elapsed > ms ? undefined : policy(info));
}
