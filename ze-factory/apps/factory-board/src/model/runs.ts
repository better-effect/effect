import { startedAtOf } from '@better-effect/zf-model';
import { DAY_MS } from '../config.ts';
import { markerEvent } from './events.ts';
import {
  firstDiff,
  given,
  groupOf,
  newestFirst,
  runnerOfWorker,
  textOrder,
  timeOf,
} from './order.ts';
import { modelOf, ownerOf } from './slots.ts';
import type { MarkedComment, RunRow, RunTrace } from './types.ts';

interface Ending {
  readonly result: string;
  readonly endedAt: number;
}

const UNKNOWN = 'unknown';
export const LEFT_RESULT = 'left at stop';

function commentOf(entry: MarkedComment): MarkedComment['comment'] {
  return entry.comment;
}

function keyOf(entry: MarkedComment): string {
  return entry.marker.run ?? `${entry.marker.worker}#${String(entry.comment.issue)}`;
}

function traceOf(entry: MarkedComment | undefined): RunTrace | undefined {
  if (entry?.marker.kind !== 'trace') return undefined;
  const { outcome, offPath, tokens, cost } = entry.marker;
  const at = timeOf(entry.comment.createdAt);
  return { at, url: entry.comment.url, outcome, offPath, tokens, cost };
}

function endingOf(entry: MarkedComment, now: number, stops: ReadonlyMap<string, number>): Ending {
  const { marker, comment } = entry;
  const created = timeOf(comment.createdAt);
  if (marker.kind === 'trace') return { result: marker.outcome, endedAt: created };
  if (marker.kind === 'released') return { result: marker.reason, endedAt: created };
  const stopped = stops.get(comment.url);
  if (stopped !== undefined) return { result: LEFT_RESULT, endedAt: stopped };
  const lease = timeOf(marker.leaseUntil);
  return lease > now ? { result: 'works', endedAt: now } : { result: 'expired', endedAt: lease };
}

function stageOf(
  claim: MarkedComment | undefined,
  released: MarkedComment | undefined,
): Partial<Pick<RunRow, 'stage' | 'step'>> {
  const marker = claim?.marker ?? released?.marker;
  if (marker?.kind === 'claim') return { stage: marker.stage, ...given('step', marker.step) };
  return marker?.kind === 'released' ? { stage: marker.stage } : {};
}

function whoOf(
  entries: readonly MarkedComment[],
  first: MarkedComment,
): Pick<RunRow, 'login' | 'machine' | 'worker'> {
  const { worker } = first.marker;
  const [login, machine] = runnerOfWorker(worker, ownerOf(entries) ?? first.comment.author);
  return { login, machine, worker };
}

function rowOf(
  key: string,
  first: MarkedComment,
  entries: readonly MarkedComment[],
  now: number,
  stops: ReadonlyMap<string, number>,
): RunRow {
  const newest = newestFirst(entries, commentOf);
  const find = (kind: MarkedComment['marker']['kind']): MarkedComment | undefined =>
    newest.find((entry) => entry.marker.kind === kind);
  const [claim, released, trace] = [find('claim'), find('released'), find('trace')];
  const ending = endingOf(trace ?? released ?? claim ?? first, now, stops);
  return {
    key,
    ...whoOf(entries, first),
    issue: first.comment.issue,
    startedAt: startedAtOf(key) ?? timeOf(first.comment.createdAt),
    endedAt: ending.endedAt,
    model: newest.map(modelOf).find((name) => name !== undefined) ?? UNKNOWN,
    ...stageOf(claim, released),
    result: ending.result,
    ...given('trace', traceOf(trace)),
    traces: entries.toSorted(byCreation).flatMap((entry) => traceOf(entry) ?? []),
    markers: entries.toSorted(byCreation).map(markerEvent),
  };
}

function byCreation(a: MarkedComment, b: MarkedComment): number {
  return firstDiff(
    timeOf(a.comment.createdAt) - timeOf(b.comment.createdAt),
    a.comment.id - b.comment.id,
  );
}

function runOf(
  key: string,
  entries: readonly MarkedComment[],
  now: number,
  stops: ReadonlyMap<string, number>,
): readonly RunRow[] {
  const first = entries.toSorted(byCreation).at(0);
  const recent = entries.some((entry) => timeOf(entry.comment.updatedAt) >= now - DAY_MS);
  return first === undefined || !recent ? [] : [rowOf(key, first, entries, now, stops)];
}

export function runRows(
  marked: readonly MarkedComment[],
  now: number,
  stops: ReadonlyMap<string, number>,
): readonly RunRow[] {
  return [...groupOf(marked, keyOf)]
    .flatMap(([key, entries]) => runOf(key, entries, now, stops))
    .toSorted((a, b) => firstDiff(b.startedAt - a.startedAt, textOrder(a.key, b.key)));
}
