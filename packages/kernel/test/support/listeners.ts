import { getEventListeners } from 'node:events';
import { rs } from '@rstest/core';

export function abortListenerCount(signal: AbortSignal): number {
  return getEventListeners(signal, 'abort').length;
}

export function observeLinks(): (parent: AbortSignal) => number {
  const links = rs.spyOn(AbortSignal, 'any');
  return (parent) => {
    let count = abortListenerCount(parent);
    for (const [index, [signals]] of links.mock.calls.entries()) {
      const result = links.mock.results[index];
      if (signals.length === 1 && signals[0] === parent && result?.type === 'return') {
        count += abortListenerCount(result.value);
      }
    }
    return count;
  };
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
