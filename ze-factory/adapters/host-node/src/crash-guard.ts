import { settleSync } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { boundedEvidence } from '@better-effect/zf-model';
import type { EventName } from '@better-effect/zf-model';

export type CrashEvent = 'unhandledRejection' | 'uncaughtExceptionMonitor';

export interface CrashTarget {
  readonly on: (name: CrashEvent, handler: (value: unknown) => void) => unknown;
  readonly off: (name: CrashEvent, handler: (value: unknown) => void) => unknown;
}

export type CrashLog = (event: EventName, detail: Readonly<Record<string, string>>) => void;

export const CRASH_EVENT = 'crash-guard';

function boundedText(value: unknown): string {
  const text = settleSync(() => errorMessage(value));
  return boundedEvidence(text.kind === 'ok' ? text.value : 'a value that cannot be printed');
}

export function listenCrashes(target: CrashTarget, log: CrashLog): () => void {
  const rejected = (reason: unknown): void => {
    log(CRASH_EVENT, { kind: 'rejection', message: boundedText(reason) });
  };
  const thrown = (error: unknown): void => {
    log(CRASH_EVENT, { kind: 'exception', message: boundedText(error) });
  };
  target.on('unhandledRejection', rejected);
  target.on('uncaughtExceptionMonitor', thrown);
  return () => {
    target.off('unhandledRejection', rejected);
    target.off('uncaughtExceptionMonitor', thrown);
  };
}
