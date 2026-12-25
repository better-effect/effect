import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HOME_FILES, homeOf, tried } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { DirectorFiles } from '@better-effect/zf-ports';
import { EVENTS_KEEP_MAX, eventsFileOf } from '@better-effect/zf-host-node';
import {
  buildActivity,
  gatherReport,
  parseEvents,
  renderActivity,
  renderReport,
  renderShort,
} from '@better-effect/zf-run-report';
import { runFilesOf } from '@better-effect/zf-state';

export const DEFAULT_REPORT_HOURS = 24;
export const HOUR_MS = 3_600_000;
export const REPORT_JSON_VERSION = 1;
export const LOOK_BACK_MS = 3 * HOUR_MS;
const JSON_INDENT = 2;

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
  readonly to?: number;
  readonly json?: boolean;
}

export function sinceOf(hours: number | undefined, now: number): number {
  return now - Math.round((hours ?? DEFAULT_REPORT_HOURS) * HOUR_MS);
}

function rotatedTexts(deps: ReportDeps, home: string, from: number): Op<readonly string[]> {
  return op('report-rotated')(async (ctx) => {
    const found: string[] = [];
    for (let index = 1; index <= EVENTS_KEEP_MAX; index += 1) {
      const name = eventsFileOf(index);
      const changed = await ctx.use(tried(deps.files.runs.modifiedAt(home, name)));
      if (changed.ok && changed.value !== undefined && changed.value < from) break;
      const text = await ctx.use(tried(deps.files.readText(path.join(home, name))));
      if (text.ok && text.value !== undefined) found.push(text.value);
    }
    return found.toReversed();
  });
}

export interface EventsRead {
  readonly text: string | undefined;
  readonly problem: string | undefined;
}

export function eventsRead(deps: ReportDeps, from: number): Op<EventsRead> {
  return op('report-events')(async (ctx) => {
    const home = homeOf(deps.env, deps.userHome);
    const file = path.join(home, HOME_FILES.events);
    const older = await ctx.use(rotatedTexts(deps, home, from));
    const read = await ctx.use(tried(deps.files.readText(file)));
    const newest = read.ok ? read.value : undefined;
    const joined = newest === undefined ? older : [...older, newest];
    const missing = read.ok
      ? `no event log at ${file}`
      : `cannot read ${file}: ${read.error.message}`;
    return {
      text: joined.length === 0 ? undefined : joined.join(''),
      problem: newest === undefined ? `report: ${missing}` : undefined,
    };
  });
}

export function reportLines(deps: ReportDeps, ask: ReportAsk): Op<readonly string[]> {
  return op('report-lines')(async (ctx) => {
    const { from, root } = ask;
    const { text: eventsText, problem } = await ctx.use(eventsRead(deps, from - LOOK_BACK_MS));
    const to = ask.to ?? deps.now();
    const report = await ctx.use(
      gatherReport({ files: runFilesOf(deps.files.runs), eventsText, runsRoot: root, from, to }),
    );
    const told = problem === undefined ? [] : [problem];
    if (ask.short) return [...told, ...renderShort(report)];
    const parsed = parseEvents(eventsText, from - LOOK_BACK_MS);
    const activity = buildActivity({ ...parsed, from, to });
    if (ask.json === true) {
      const version = REPORT_JSON_VERSION;
      return JSON.stringify({ version, problem, activity, report }, null, JSON_INDENT).split('\n');
    }
    return [...told, ...renderActivity(activity), '', ...renderReport(report)];
  });
}
