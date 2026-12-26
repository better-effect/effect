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
