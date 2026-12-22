import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HOME_FILES, homeOf, tried } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { DirectorFiles } from '@better-effect/zf-ports';
import { EVENTS_ROTATED_FILE } from '@better-effect/zf-host-node';
import { gatherReport, renderReport, renderShort } from '@better-effect/zf-run-report';
import { runFilesOf } from '@better-effect/zf-state';

export const DEFAULT_REPORT_HOURS = 24;
export const HOUR_MS = 3_600_000;

export interface ReportDeps {
  readonly files: DirectorFiles;
  readonly env: Environment;
  readonly userHome: string;
  readonly now: () => number;
}
export interface ReportAsk {
  readonly from: number;
  readonly root: string | undefined;
  readonly short: boolean;
}

export function sinceOf(hours: number | undefined, now: number): number {
  return now - (hours ?? DEFAULT_REPORT_HOURS) * HOUR_MS;
}

export function reportLines(deps: ReportDeps, ask: ReportAsk): Op<readonly string[]> {
  return op('report-lines')(async (ctx) => {
    const home = homeOf(deps.env, deps.userHome);
    const file = path.join(home, HOME_FILES.events);
    const older = await ctx.use(tried(deps.files.readText(path.join(home, EVENTS_ROTATED_FILE))));
    const read = await ctx.use(tried(deps.files.readText(file)));
    const joined = [older.ok ? older.value : undefined, read.ok ? read.value : undefined].filter(
      (text) => text !== undefined,
    );
    const report = await ctx.use(
      gatherReport({
        files: runFilesOf(deps.files.runs),
        eventsText: joined.length === 0 ? undefined : joined.join(''),
        runsRoot: ask.root,
        from: ask.from,
        to: deps.now(),
      }),
    );
    const lines = ask.short ? renderShort(report) : renderReport(report);
    if (!read.ok) return [`report: cannot read ${file}: ${read.error.message}`, ...lines];
    return read.value === undefined ? [`report: no event log at ${file}`, ...lines] : lines;
  });
}
