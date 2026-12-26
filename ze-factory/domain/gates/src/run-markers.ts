import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GateDeps } from './gate-types.ts';

export const MARKERS_FILE = 'inputs/markers.txt';
export const SAVED_ISSUE_FILE = 'inputs/issue.md';
const MARKER_LINE: Readonly<RegExp> = Object.freeze(/^(\d{4}-\d\d-\d\dT\S+) ([a-z-]+) (\w+) /u);
const VERDICT_PREFIX = 'verdict-';

export interface RunMarker {
  readonly at: string;
  readonly key: string;
  readonly on: string;
}

export function savedText(
  d: Pick<GateDeps, 'readText'>,
  runDir: string,
  name: string,
): Op<string | undefined> {
  return op('gate-saved-text')(async (ctx) => {
    const read = await ctx.use(attempt(d.readText(path.join(runDir, name))));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

export function runMarkersOf(text: string): readonly RunMarker[] {
  return text.split(/\r?\n/u).flatMap((line) => {
    const [, at, key, on] = MARKER_LINE.exec(line) ?? [];
    return at === undefined || key === undefined || on === undefined ? [] : [{ at, key, on }];
  });
}

export function newestOf(markers: readonly RunMarker[], key: string): RunMarker | undefined {
  return markers.findLast((marker) => marker.key === key);
}

export function disputeStands(markers: readonly RunMarker[]): boolean {
  const accepted = markers.findLastIndex((marker) => marker.key === 'dispute-accepted');
  const verdict = markers.findLastIndex(
    (marker) => marker.key.startsWith(VERDICT_PREFIX) && marker.on !== 'issue',
  );
  return accepted > verdict;
}
