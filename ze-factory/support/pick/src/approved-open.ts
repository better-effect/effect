import { APPROVED_HINT, UNMOVED_HINT } from './model.ts';
import type { Candidate } from './model.ts';
import { isCategoryStage } from './categories.ts';
import { newest } from './pick-markers.ts';
import type { Marker } from './pick-markers.ts';

export const AUTHOR_MARKERS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['plan-review', ['PLAN READY', 'planner']],
  ['red-review', ['RED READY', 'worker']],
  ['code-review', ['GREEN READY', 'worker']],
  ['merge', ['GREEN READY', 'worker']],
]);

const REVIEW_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

export function verdictAfter(markers: readonly Marker[], readyWord: string): Marker | undefined {
  const ready = newest(markers, readyWord);
  const whole = markers.filter((marker) => !isCategoryStage(marker.fields.get('stage') ?? ''));
  const verdict = newest(whole, 'VERDICT');
  return ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt
    ? undefined
    : verdict;
}

export function withdrawnAfter(markers: readonly Marker[], verdict: Marker): boolean {
  const withdrawn = newest(markers, 'MERGE WITHDRAWN');
  return withdrawn !== undefined && withdrawn.createdAt > verdict.createdAt;
}

export function approvedOpen(candidate: Candidate, markers: readonly Marker[]): boolean {
  if (!REVIEW_STATES.includes(candidate.state)) return false;
  const readyWord = AUTHOR_MARKERS.get(candidate.state)?.[0];
  const verdict = readyWord === undefined ? undefined : verdictAfter(markers, readyWord);
  if (verdict?.approved !== true) return false;
  return verdict.fields.get('independence') !== 'waived' && !withdrawnAfter(markers, verdict);
}

export function approvedHint(candidate: Candidate, markers: readonly Marker[]): string {
  if (!approvedOpen(candidate, markers)) return '';
  return candidate.state === 'code-review' ? APPROVED_HINT : UNMOVED_HINT;
}
