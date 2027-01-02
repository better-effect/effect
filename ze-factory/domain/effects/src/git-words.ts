import { isRunnerFaultMessage } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';

export const GIT_CLASS: Readonly<Record<string, FailureClass>> = Object.freeze({
  'remote-moved': 'stale',
  'remote-refused': 'permission-denied',
  'push-auth': 'permission-denied',
  'push-timeout': 'ambiguous-write',
});

const DEFECT_WORDS: readonly string[] = Object.freeze(['push-input-invalid']);
export const TRACKING_WORD = 'push-tracking-failed';

export const CONTENT_REFUSED_WORD = 'push-content-refused';

export function isGitWord(message: string): boolean {
  return Object.hasOwn(GIT_CLASS, message) || message === CONTENT_REFUSED_WORD;
}

export function defectOf(message: string): string | undefined {
  if (message.startsWith('defect:')) return message;
  if (isRunnerFaultMessage(message)) return `defect: ${message}`;
  return DEFECT_WORDS.includes(message) ? `defect: ${message}` : undefined;
}
