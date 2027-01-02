import { releaseMatchesClaim } from '@better-effect/tools-pick/lease';
import type { TrackerComment } from '@better-effect/zf-model';
import { markerKeyOfLine, parseMarker } from '@better-effect/zf-process-rules';
import type { ClaimMarker, ReleasedMarker } from '@better-effect/zf-process-rules';

export interface Drops {
  readonly count: number;
  readonly since: number;
  readonly reason: string;
}

export const QUIET_ENDS: readonly string[] = Object.freeze(['handoff', 'waiting', 'done']);
export const DROPS_SHOWN = 5;
const RESTART: readonly string[] = Object.freeze([
  'plan-ready',
  'tests-ready',
  'implementation-ready',
  'verified',
  'merge-withdrawn',
  'verdict-approved',
  'verdict-changes-requested',
]);
export function inOrder(comments: readonly TrackerComment[]): readonly TrackerComment[] {
  const trusted = comments.filter((c) => c.trusted);
  return trusted.toSorted(byCreation);
}
function byCreation(a: TrackerComment, b: TrackerComment): number {
  const age = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return age === 0 ? a.id - b.id : age;
}
export function turnOf(comment: TrackerComment): string | undefined {
  const key = markerKeyOfLine(comment.body.split('\n')[0] ?? '');
  return key !== undefined && RESTART.includes(key) ? key : undefined;
}
function append(
  prior: Drops | undefined,
  claims: ClaimMarker[],
  end: ReleasedMarker,
): Drops | undefined {
  const index = claims.findLastIndex((c) => releaseMatchesClaim(c, end));
  if (index < 0) return prior;
  const [claim] = claims.splice(index, 1);
  if (claim === undefined || !['stopped', 'blocked'].includes(end.reason)) return prior;
  return {
    count: (prior?.count ?? 0) + 1,
    since: prior?.since ?? Date.parse(claim.createdAt),
    reason: end.reason,
  };
}
function resets(comment: TrackerComment, marker: ReturnType<typeof parseMarker>): boolean {
  return (
    turnOf(comment) !== undefined ||
    (marker?.kind === 'released' && QUIET_ENDS.includes(marker.reason))
  );
}
export function droppedRunsOf(
  comments: readonly TrackerComment[],
  from: number,
): Drops | undefined {
  let drops: Drops | undefined;
  const claims: ClaimMarker[] = [];
  for (const comment of inOrder(comments)) {
    const marker = parseMarker(comment);
    if (marker?.kind === 'claim') {
      claims.push(marker);
      continue;
    }
    if (resets(comment, marker)) {
      drops = undefined;
      claims.length = 0;
    } else if (marker?.kind === 'released' && Date.parse(marker.createdAt) > from) {
      drops = append(drops, claims, marker);
    }
  }
  return drops;
}
