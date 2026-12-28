import { settleSync } from '@better-effect/core';
import { writeConsoleError } from '@better-effect/kernel/internal';

/**
 * Receives an error that no run receives.
 * @see https://better-effect.dev/api/wire/ErrorReporter
 */
export type ErrorReporter = (error: unknown) => void;

function reportByDefault(error: unknown): void {
  settleSync(() => {
    const host: unknown = Reflect.get(globalThis, 'reportError');
    if (typeof host === 'function') Reflect.apply(host, globalThis, [error]);
    else writeConsoleError(error);
  });
}

export function errorReporter(onError?: ErrorReporter): ErrorReporter {
  if (onError === undefined) return reportByDefault;
  return (error) => {
    const called = settleSync(() => {
      onError(error);
    });
    if (called.kind === 'ok') return;
    reportByDefault(error);
    reportByDefault(called.defect);
  };
}
