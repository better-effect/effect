import { notImplemented } from '@better-effect/kernel';

/** The options of `gate`. @see https://better-effect.dev/api/sync/GateOptions */
export interface GateOptions {
  readonly startOpen?: boolean;
}

/** The options of `Gate.wait`. @see https://better-effect.dev/api/sync/GateWaitOptions */
export interface GateWaitOptions {
  readonly signal?: AbortSignal;
}

/** A latch: waiters pass while it is open and wait while it is closed. @see https://better-effect.dev/api/sync/Gate */
export interface Gate {
  readonly open: () => void;
  readonly close: () => void;
  readonly pulse: () => void;
  readonly wait: (options?: GateWaitOptions) => Promise<void>;
  readonly closed: boolean;
}

/** Makes a gate that is closed unless `startOpen` is true. @see https://better-effect.dev/api/sync/gate */
export const gate: (options?: GateOptions) => Gate = notImplemented;
