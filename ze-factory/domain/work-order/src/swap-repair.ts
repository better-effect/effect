import type { ItemSnapshot, WorkState } from '@better-effect/zf-model';
import { fieldsOf, sameSha, wordsOf } from '@better-effect/zf-model';
import { newestMarkerOf, verdictFieldsOf, verdictStageOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';

const REVIEW_OF: Readonly<Partial<Record<WorkState, string>>> = Object.freeze({
  red: 'red-review',
  green: 'code-review',
});

export function isSwapRepair(
  state: WorkState,
  snapshot: Pick<ItemSnapshot, 'pull'>,
  markers: readonly Marker[],
): boolean {
  const review = REVIEW_OF[state];
  const newest = newestMarkerOf(markers, state);
  if (review === undefined || newest === undefined) return false;
  if (state === 'red' && newest.key === 'tests-ready') return true;
  if (state === 'green' && newest.key === 'implementation-ready') {
    return sameSha(fieldsOf(wordsOf(newest.firstLine)).get('sha'), snapshot.pull?.headSha);
  }
  return (
    verdictFieldsOf(newest)?.approved === true &&
    verdictStageOf(newest, markers.slice(0, markers.indexOf(newest))) === review
  );
}
