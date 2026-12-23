import { newest } from './pick-markers.ts';
import type { Marker } from './pick-markers.ts';
import type { Candidate } from './model.ts';

const REVIEW_STATE = 'code-review';
const READY_WORD = 'GREEN READY';

export function verdictAfter(markers: readonly Marker[], readyWord: string): Marker | undefined {
  const ready = newest(markers, readyWord);
  const verdict = newest(markers, 'VERDICT');
  return ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt
    ? undefined
    : verdict;
}

export function withdrawnAfter(markers: readonly Marker[], verdict: Marker): boolean {
  const withdrawn = newest(markers, 'MERGE WITHDRAWN');
  return withdrawn !== undefined && withdrawn.createdAt > verdict.createdAt;
}

export function approvedOpen(candidate: Candidate, markers: readonly Marker[]): boolean {
  if (candidate.state !== REVIEW_STATE) return false;
  const verdict = verdictAfter(markers, READY_WORD);
  if (verdict === undefined || !verdict.approved) return false;
  return verdict.fields.get('independence') !== 'waived' && !withdrawnAfter(markers, verdict);
}
