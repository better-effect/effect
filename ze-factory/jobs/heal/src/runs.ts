import { oneLineOf } from '@better-effect/zf-job-contract';
import { HOUR_MS, WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { RunOutcome, TrackerComment } from '@better-effect/zf-model';
import { parseMarker } from '@better-effect/zf-process-rules';
import type { TraceMarker } from '@better-effect/zf-process-rules';
import { WINDOW_HOURS } from './options.ts';

export interface CountedRun {
  readonly at: string;
  readonly stage: string;
  readonly outcome: RunOutcome;
  readonly class: string;
  readonly gate: string;
  readonly cost: number | 'unknown' | 'unpriced';
  readonly run: string;
  readonly cause: string;
  readonly note?: string;
}

export const WINDOW_MS = WINDOW_HOURS * HOUR_MS;

const CAUSE: Readonly<RegExp> = Object.freeze(/^cause: (.+)$/mu);
const CAUSE_MAX = 200;
const ENDED_BY_OTHERS: readonly string[] = Object.freeze(['stopped', 'ownership-lost']);

export const isStage = (stage: string): boolean => WORK_STATE_NAMES.some((name) => name === stage);

function countedOf(marker: TraceMarker, body: string, since: number): CountedRun | undefined {
  const { stage, outcome, createdAt, run, cost, failureClass, gate } = marker;
  if (stage === undefined || !isStage(stage) || ENDED_BY_OTHERS.includes(outcome)) {
    return undefined;
  }
  if (!(Date.parse(createdAt) >= since)) return undefined;
  return {
    at: createdAt,
    stage,
    outcome,
    class: failureClass ?? 'none',
    gate: gate ?? 'none',
    cost,
    run,
    cause: oneLineOf(CAUSE.exec(body)?.[1] ?? '', CAUSE_MAX),
  };
}

export function runsOf(comments: readonly TrackerComment[], since: number): readonly CountedRun[] {
  const newest = new Map<string, { readonly marker: TraceMarker; readonly body: string }>();
  for (const comment of comments) {
    const marker = parseMarker(comment);
    if (marker?.kind !== 'trace') continue;
    const held = newest.get(marker.run);
    if (held === undefined || marker.createdAt >= held.marker.createdAt) {
      newest.set(marker.run, { marker, body: comment.body });
    }
  }
  return [...newest.values()]
    .flatMap(({ marker, body }) => countedOf(marker, body, since) ?? [])
    .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
