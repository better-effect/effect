import { op } from '@better-effect/kernel';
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

export function runsRootOf(events: readonly ReportEvent[]): string | undefined {
  const runs = events.flatMap((event) =>
    event.event === 'run-ended' && event.runID !== undefined ? [event.runID] : [],
  );
  for (const event of events) {
    const file = event.detail['path'];
    if (event.event !== 'transcript-saved' || typeof file !== 'string') continue;
    for (const runID of runs) {
      const tail = `/${runID}${SAVED}`;
      if (file.endsWith(tail)) return file.slice(0, -tail.length);
    }
  }
  return undefined;
}

function foldersOf(
  input: GatherInput,
  runs: readonly string[],
  root: string | undefined,
): Op<ReadonlyMap<string, FolderFacts>> {
  return op('report-folders')(async (ctx) => {
    const folders = new Map<string, FolderFacts>();
    if (root === undefined) return folders;
    for (const runID of runs) {
      folders.set(runID, await ctx.use(folderFacts(input.files, `${root}/${runID}`)));
    }
    return folders;
  });
}

export function gatherReport(input: GatherInput): Op<RunReport> {
  return op('report-gather')(async (ctx) => {
    const parsed = parseEvents(input.eventsText);
    const windowed = inWindow(parsed.events, input.from);
    const runs = [...new Set(runEndsOf(windowed).map((end) => end.runID))];
    const root = input.runsRoot ?? runsRootOf(parsed.events);
    const folders = await ctx.use(foldersOf(input, runs, root));
    return buildReport({
      events: parsed.events,
      folders,
      unreadable: parsed.unreadable + (root === undefined && runs.length > 0 ? runs.length : 0),
      from: input.from,
      to: input.to,
    });
  });
}
