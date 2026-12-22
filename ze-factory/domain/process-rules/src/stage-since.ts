import type { Marker } from './route-facts.ts';

export const STAGE_MARKER_KEYS: readonly string[] = Object.freeze([
  'plan-ready',
  'verdict-approved',
  'verdict-changes-requested',
  'verified',
  'plan-gap',
  'lint-plan-gap',
  'tests-ready',
  'dispute-accepted',
  'dispute',
  'dispute-rejected',
  'frozen-line-missing',
  'tests-carried',
  'implementation-ready',
  'queued',
  'conflict',
  'failed-check',
  'not-ready',
  'queue-ejected',
  'merge-check-failed',
  'merge-withdrawn',
]);

function timeOf(marker: Marker): number {
  const time = Date.parse(marker.createdAt);
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

export function stageSinceOf(markers: readonly Marker[]): string | undefined {
  let newest: Marker | undefined;
  for (const marker of markers) {
    if (!STAGE_MARKER_KEYS.includes(marker.key)) continue;
    if (newest === undefined || timeOf(marker) >= timeOf(newest)) newest = marker;
  }
  return newest?.createdAt;
}
