import { LATE_ROUND } from './model.ts';

export interface VerdictMarker {
  readonly word: string;
  readonly createdAt: string;
  readonly fields: ReadonlyMap<string, string>;
}

const STAGE_OF_AUTHOR: ReadonlyMap<string, string> = new Map([
  ['PLAN READY', 'plan-review'],
  ['RED READY', 'red-review'],
  ['GREEN READY', 'code-review'],
]);

function newestBefore(
  markers: readonly VerdictMarker[],
  before: VerdictMarker,
  pick: (marker: VerdictMarker) => boolean,
): VerdictMarker | undefined {
  return markers.findLast((marker) => pick(marker) && marker.createdAt <= before.createdAt);
}

export function stageOfVerdict(
  verdict: VerdictMarker,
  markers: readonly VerdictMarker[],
): string | undefined {
  const named = verdict.fields.get('stage');
  if (named !== undefined) return named;
  const author = newestBefore(markers, verdict, (marker) => STAGE_OF_AUTHOR.has(marker.word));
  return author === undefined ? undefined : STAGE_OF_AUTHOR.get(author.word);
}

function reviewerOfVerdict(
  verdict: VerdictMarker,
  markers: readonly VerdictMarker[],
  stage: string,
): string | undefined {
  const named = verdict.fields.get('reviewer');
  if (named !== undefined) return named;
  const claim = newestBefore(
    markers,
    verdict,
    (marker) => marker.word === 'CLAIM' && marker.fields.get('stage') === stage,
  );
  return claim?.fields.get('worker');
}

export function verdictsOfStage(
  markers: readonly VerdictMarker[],
  stage: string,
): readonly { readonly reviewer: string | undefined }[] {
  return markers
    .filter((marker) => marker.word === 'VERDICT' && stageOfVerdict(marker, markers) === stage)
    .map((verdict) => ({ reviewer: reviewerOfVerdict(verdict, markers, stage) }));
}

export function lateRound(verdictCount: number): boolean {
  return verdictCount + 1 >= LATE_ROUND;
}
