/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Clock } from '../ports.ts';

/** Calls the entry once with an event. */
export type Invoke = (event: unknown) => Promise<unknown>;

/** How many invocations to make and how. */
export interface DrivePlan {
  /** Measured invocations. */
  readonly total: number;
  /** Invocations before measuring starts (not counted, not timed). */
  readonly warmup: number;
  /** Maximum invocations in flight at once. */
  readonly concurrency: number;
}

/** What one drive measured. */
export interface DriveResult {
  /** Measured invocations that resolved. */
  readonly completed: number;
  /** Measured invocations that rejected. */
  readonly failures: number;
  /** Highest number of invocations in flight at any moment (warm-up included). */
  readonly maxInFlight: number;
  /** Latency of each completed measured invocation, in milliseconds. */
  readonly latenciesMs: readonly number[];
  /** Wall time of the measured part, in milliseconds. */
  readonly elapsedMs: number;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Drives `invoke` with the same event: warm-up first, then `total` measured calls with at most `concurrency` in flight; a rejection is counted, never thrown. */
export function runInvocations(
  _invoke: Invoke,
  _event: unknown,
  _plan: DrivePlan,
  _clock: Clock,
): Promise<DriveResult> {
  return notImplemented();
}
