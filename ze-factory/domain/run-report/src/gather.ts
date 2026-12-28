import path from 'node:path';
import { op } from '@better-effect/kernel';
import { isRunID } from '@better-effect/zf-model';
import type { Op } from '@better-effect/kernel';
import { parseEvents, inWindow } from './events.ts';
import type { ReportEvent } from './events.ts';
import { folderFacts } from './folder.ts';
import type { FolderFacts, ReportFiles } from './folder.ts';
import { buildReport } from './report.ts';
import type { RunReport } from './report-types.ts';
import { runEndsOf } from './runs.ts';

export interface GatherInput {
  readonly files: ReportFiles;
  readonly eventsText: string | undefined;
  readonly runsRoot: string | undefined;
  readonly from: number;
  readonly to: number;
}

const SAVED = '/transcript.txt';

function plainRoot(root: string): boolean {
  return path.isAbsolute(root) && path.normalize(root) === root;
}

function rootOfSaved(file: string, runIDs: readonly string[]): string | undefined {
  for (const runID of runIDs) {
    const tail = `/${runID}${SAVED}`;
    if (isRunID(runID) && file.endsWith(tail) && plainRoot(file.slice(0, -tail.length))) {
      return file.slice(0, -tail.length);
    }
  }
  return undefined;
}

export function runsRootOf(events: readonly ReportEvent[]): string | undefined {
  const ended = events.flatMap((event) =>
    event.event === 'run-ended' && event.runID !== undefined ? [event.runID] : [],
  );
  for (const event of events) {
    const file = event.detail['path'];
    if (event.event !== 'transcript-saved' || typeof file !== 'string') continue;
    const root = rootOfSaved(file, event.runID === undefined ? ended : [event.runID]);
    if (root !== undefined) return root;
  }
  return undefined;
}

export function folderOf(root: string, runID: string): string | undefined {
  if (!isRunID(runID)) return undefined;
  const base = path.resolve(root);
  const folder = path.resolve(base, runID);
  return folder.startsWith(`${base}${path.sep}`) ? folder : undefined;
}

interface Folders {
  readonly folders: ReadonlyMap<string, FolderFacts>;
  readonly refused: number;
}

function foldersOf(
  input: GatherInput,
  runs: readonly string[],
  root: string | undefined,
): Op<Folders> {
  return op('report-folders')(async (ctx) => {
    const folders = new Map<string, FolderFacts>();
    if (root === undefined) return { folders, refused: 0 };
    let refused = 0;
    for (const runID of runs) {
      const folder = folderOf(root, runID);
      if (folder === undefined) refused += 1;
      else folders.set(runID, await ctx.use(folderFacts(input.files, folder)));
    }
    return { folders, refused };
  });
}

export function gatherReport(input: GatherInput): Op<RunReport> {
  return op('report-gather')(async (ctx) => {
    const parsed = parseEvents(input.eventsText, input.from);
    const windowed = inWindow(parsed.events, input.from, input.to);
    const runs = [...new Set(runEndsOf(windowed).map((end) => end.runID))];
    const root = input.runsRoot ?? runsRootOf(parsed.events);
    const read = await ctx.use(foldersOf(input, runs, root));
    const lost = root === undefined ? runs.length : read.refused;
    return buildReport({
      events: inWindow(parsed.events, input.from, input.to),
      folders: read.folders,
      unreadable: parsed.unreadable + lost,
      from: input.from,
      to: input.to,
    });
  });
}
