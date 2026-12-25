import { isRecordOrArray } from '@better-effect/kernel/guards';

export const NO_ANSWER = 'the GitHub API gave no answer';
const NOT_REACHED = 'the GitHub API was not reached: connection refused';
const UNSENT_CODES: ReadonlySet<unknown> = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'ENOTFOUND',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export function noAnswerText(error: unknown): string {
  const cause = isRecordOrArray(error) ? error['cause'] : undefined;
  return isRecordOrArray(cause) && UNSENT_CODES.has(cause['code']) ? NOT_REACHED : NO_ANSWER;
}
