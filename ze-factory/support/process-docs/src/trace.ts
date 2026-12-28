import { isRecord } from '@better-effect/kernel/guards';
import type { ProcessLayout } from './layout.ts';
import { linksIn, liveFiles } from './model.ts';
import type { ProcessDocs, ProcessPlaces } from './model.ts';
import { processPathsIn } from './paths.ts';

export const LOOP_READS = 3;
export const INPUT_KEYS: readonly string[] = Object.freeze([
  'input',
  'arguments',
  'args',
  'toolInput',
]);

export interface Read {
  readonly session: string;
  readonly path: string;
}

export interface SessionTrace {
  readonly session: string;
  readonly path: readonly string[];
  readonly offPath: readonly string[];
  readonly loops: readonly string[];
  readonly loadedLines: number;
}

export interface TraceReport {
  readonly sessions: readonly SessionTrace[];
  readonly liveCount: number;
  readonly neverRead: readonly string[];
}

export function pathsIn(event: unknown, layout: ProcessLayout): readonly string[] {
  if (Array.isArray(event)) return event.flatMap((item: unknown) => pathsIn(item, layout));
  if (!isRecord(event)) return [];
  return Object.entries(event).flatMap(([key, value]) =>
    INPUT_KEYS.includes(key) && value !== undefined
      ? processPathsIn(JSON.stringify(value), layout)
      : pathsIn(value, layout),
  );
}

const linesOf = (docs: ProcessDocs, file: string): number =>
  docs.has(file) ? (docs.get(file) ?? '').split('\n').length : 0;

function traceOf(
  docs: ProcessDocs,
  places: ProcessPlaces,
  session: string,
  path: readonly string[],
): SessionTrace {
  const { entry } = places;
  const named = new Set<string>([entry, ...linksIn(docs.get(entry) ?? '', places)]);
  const offPath: string[] = [];
  const counts = new Map<string, number>();
  for (const file of path) {
    if (!named.has(file)) offPath.push(file);
    for (const link of linksIn(docs.get(file) ?? '', places)) named.add(link);
    counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  return {
    session,
    path,
    offPath: [...new Set(offPath)],
    loops: [...counts].filter(([, count]) => count >= LOOP_READS).map(([file]) => file),
    loadedLines: [...counts.keys()].reduce((sum, file) => sum + linesOf(docs, file), 0),
  };
}

export function traceReport(
  docs: ProcessDocs,
  reads: readonly Read[],
  places: ProcessPlaces,
): TraceReport {
  const bySession = new Map<string, string[]>();
  for (const read of reads) {
    bySession.set(read.session, [...(bySession.get(read.session) ?? []), read.path]);
  }
  const read = new Set(reads.map((item) => item.path));
  const live = liveFiles(docs, places);
  return {
    sessions: [...bySession].map(([session, path]) => traceOf(docs, places, session, path)),
    liveCount: live.length,
    neverRead: live.filter((file) => file !== places.entry && !read.has(file)),
  };
}
