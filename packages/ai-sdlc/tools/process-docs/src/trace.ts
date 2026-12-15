import { isRecord } from '@better-effect/kernel/guards';
import { AGENTS, linksIn, liveFiles } from './model.ts';
import type { ProcessDocs } from './model.ts';

export const LOOP_READS = 3;
export const INPUT_KEYS: readonly string[] = Object.freeze([
  'input',
  'arguments',
  'args',
  'toolInput',
]);

const processPath = (): RegExp => /(?<!packages\/)ai-sdlc\/[\w./-]+\.md|\bAGENTS\.md/gu;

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

const pathsInText = (text: string): readonly string[] =>
  [...text.matchAll(processPath())].map(([named]) => named);

export function pathsIn(event: unknown): readonly string[] {
  if (Array.isArray(event)) return event.flatMap((item: unknown) => pathsIn(item));
  if (!isRecord(event)) return [];
  return Object.entries(event).flatMap(([key, value]) =>
    INPUT_KEYS.includes(key) && value !== undefined
      ? pathsInText(JSON.stringify(value))
      : pathsIn(value),
  );
}

const linesOf = (docs: ProcessDocs, file: string): number =>
  docs.has(file) ? (docs.get(file) ?? '').split('\n').length : 0;

function traceOf(docs: ProcessDocs, session: string, path: readonly string[]): SessionTrace {
  const named = new Set<string>([AGENTS, ...linksIn(docs.get(AGENTS) ?? '')]);
  const offPath: string[] = [];
  const counts = new Map<string, number>();
  for (const file of path) {
    if (!named.has(file)) offPath.push(file);
    for (const link of linksIn(docs.get(file) ?? '')) named.add(link);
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

export function traceReport(docs: ProcessDocs, reads: readonly Read[]): TraceReport {
  const bySession = new Map<string, string[]>();
  for (const read of reads) {
    bySession.set(read.session, [...(bySession.get(read.session) ?? []), read.path]);
  }
  const read = new Set(reads.map((item) => item.path));
  const live = liveFiles(docs);
  return {
    sessions: [...bySession].map(([session, path]) => traceOf(docs, session, path)),
    liveCount: live.length,
    neverRead: live.filter((file) => file !== AGENTS && !read.has(file)),
  };
}
