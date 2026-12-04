// Counts the abort listeners currently attached to a signal (leak checks).
// Test code only; frozen once committed.
import { getEventListeners } from 'node:events';

export function abortListenerCount(signal: AbortSignal): number {
  return getEventListeners(signal, 'abort').length;
}
