import { notImplemented } from '../not-implemented.ts';

export interface Cancellation {
  readonly signal: AbortSignal;
  readonly abort: (reason?: unknown) => void;
}

export function cancellation(): Cancellation {
  return notImplemented();
}
