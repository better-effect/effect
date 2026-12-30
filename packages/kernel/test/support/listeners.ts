import { getEventListeners } from 'node:events';

export function abortListenerCount(signal: AbortSignal): number {
  return getEventListeners(signal, 'abort').length;
}

export function stopAbortEvent(signal: AbortSignal): void {
  signal.addEventListener(
    'abort',
    (event) => {
      event.stopImmediatePropagation();
    },
    { once: true },
  );
}
