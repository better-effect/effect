import { run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { captureOp } from './airlocks/attempt.ts';

/**
 * The place of one run: its number overall, the index of its step and its number inside that step.
 * @see https://better-effect.dev/api/schedule/AttemptPosition
 */
export interface AttemptPosition {
  readonly attempt: number;
  readonly step: number;
  readonly stepAttempt: number;
}

/**
 * What `onAttempt` receives: one `start` before each run and one end event after it.
 * @see https://better-effect.dev/api/schedule/AttemptEvent
 */
export type AttemptEvent<A, E> =
  | { readonly kind: 'start'; readonly position: AttemptPosition }
  | {
      readonly kind: 'ok';
      readonly position: AttemptPosition;
      readonly value: A;
      readonly duration: number;
      readonly delay: number | undefined;
    }
  | {
      readonly kind: 'failure';
      readonly position: AttemptPosition;
      readonly error: E;
      readonly duration: number;
      readonly delay: number | undefined;
    }
  | {
      readonly kind: 'defect';
      readonly position: AttemptPosition;
      readonly defect: unknown;
      readonly duration: number;
    }
  | {
      readonly kind: 'aborted';
      readonly position: AttemptPosition;
      readonly reason: unknown;
      readonly duration: number;
    };

export function endEventOf<A, E>(
  result: Result<A, E>,
  position: AttemptPosition,
  duration: number,
  delay: number | undefined,
): AttemptEvent<A, E> {
  switch (result.kind) {
    case 'ok':
      return { kind: 'ok', position, value: result.value, duration, delay };
    case 'failure':
      return { kind: 'failure', position, error: result.error, duration, delay };
    case 'defect':
      return { kind: 'defect', position, defect: result.defect, duration };
    case 'aborted':
      return { kind: 'aborted', position, reason: result.reason, duration };
    default:
      return result satisfies never;
  }
}

interface Delivery {
  readonly work: Promise<Result<unknown, unknown>>;
}

export function deliver<Event>(hook: (event: Event) => unknown, event: Event): Delivery {
  return { work: run(captureOp(() => hook(event))) };
}
