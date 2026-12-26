import { requireFeature } from './internal/platform.ts';

/**
 * The attempt number that an op sees when its run context gives none.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_ATTEMPT
 */
export const DEFAULT_ATTEMPT = 1;

/**
 * The milliseconds that detached work may still run after its run is aborted, when the run context gives no `detachGraceMs`.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_DETACH_GRACE
 */
export const DEFAULT_DETACH_GRACE = 30_000;

/**
 * The source of random numbers that an op uses when its run context gives none.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_RANDOM
 */
export const DEFAULT_RANDOM = (): number => Math.random();

requireFeature('AbortController', '@better-effect/core');
requireFeature('AbortSignal.prototype.throwIfAborted', '@better-effect/core');

/**
 * The signal that an op sees when its run context gives none; it never aborts.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_SIGNAL
 */
export const DEFAULT_SIGNAL: AbortSignal = new AbortController().signal;
