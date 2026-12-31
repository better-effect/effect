import type { PullCheck } from './documents.ts';

export type CheckState = 'success' | 'failure' | 'pending' | 'skipped';

const FAILED: readonly string[] = Object.freeze([
  'failure',
  'error',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
  'stale',
]);
const PASSED: readonly string[] = Object.freeze(['success', 'neutral']);
const WAITING: readonly string[] = Object.freeze([
  'queued',
  'in_progress',
  'pending',
  'waiting',
  'requested',
  'expected',
]);
const SKIPPED = 'skipped';

export function checkStateOf(check: Pick<PullCheck, 'status'>): CheckState {
  const word = check.status.toLowerCase();
  if (FAILED.includes(word)) return 'failure';
  if (PASSED.includes(word)) return 'success';
  if (word === SKIPPED) return 'skipped';
  return 'pending';
}

export function knownCheckWord(word: string): boolean {
  return (
    FAILED.includes(word) || PASSED.includes(word) || WAITING.includes(word) || word === SKIPPED
  );
}
