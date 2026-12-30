import { homedir } from 'node:os';
import { join } from 'node:path';
import { err, ok, op } from '@better-effect/kernel';
import { placesOf, readProcessDocs } from '@better-effect/tools-process-docs';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { Op, SyncResult } from '@better-effect/kernel';
import { MINUTE_MS } from '@better-effect/zf-model';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import type { PriceTable } from '@better-effect/zf-pricing';
import { logFilesSince, readLines } from './airlocks/otel-files.ts';
import { isBefore } from './line-time.ts';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import { defaultProcessRoot } from './airlocks/process-root.ts';
import { withComparison } from './compare.ts';
import { comparisonLines, comparisonSummary } from './compare-render.ts';
import { OtelReportError } from './errors.ts';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { sessionEventOf } from './events.ts';
import { parseFlags, textFlag } from './flags.ts';
import type { FlagKinds, FlagValues } from './flags.ts';
import type { Limits, SessionEvent, SessionTelemetry } from './model.ts';
import { slowExtrasOf } from './slow-report.ts';
import type { SlowExtras } from './slow.ts';
import { vendorRows, vendorTable } from './vendors.ts';
import { logRecordsOf } from './otlp.ts';
import type { LogRecord } from './otlp.ts';
import { detailOf, shownSessions, tableOf } from './render.ts';
import { DEFAULT_LIMITS, sessionFolder } from './sessions.ts';
import { harnessSources } from './sources.ts';
import type { EventSource } from './sources.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'otel-report:';
export const DEFAULT_WINDOW = 120;
export const OTEL_HOME_VARIABLE = 'BE_OTEL_HOME';
export const USAGE =
  'usage: otel-report --process-folder <folder> --process-entry <file> [--jobs-folder <folder>] [--window <minutes>] [--dir <folder>] [--slot <id>] [--session <id>] [--hung-tool <minutes>] [--hung-model <minutes>] [--compare] [--process <folder>] [--all] [--vendors] [--json]';

export interface Options {
  readonly directory: string;
  readonly window: number;
  readonly limits: Limits;
  readonly slot: string | undefined;
  readonly session: string | undefined;
  readonly all: boolean;
  readonly json: boolean;
  readonly vendors?: boolean;
  readonly compare?: boolean;
  readonly processRoot?: string;
  readonly layout?: ProcessLayout;
  readonly prices?: PriceTable;
}

export interface Report {
  readonly now: number;
  readonly window: number;
  readonly files: readonly string[];
  readonly sessions: readonly SessionTelemetry[];
  readonly slow?: Readonly<Record<string, SlowExtras>>;
  readonly compareProblem?: string;
  readonly prices?: { readonly checked: string };
}

export function defaultDirectory(env: Readonly<Record<string, string | undefined>>): string {
  return env[OTEL_HOME_VARIABLE] ?? join(homedir(), '.better-effect', 'otel');
}

function minutes(value: string | undefined, fallback: number): number | undefined {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed * MINUTE_MS : undefined;
}

function compareOptions(
  processRoot: string | undefined,
  compare: boolean,
): Pick<Options, 'compare' | 'processRoot'> {
  if (!compare) return {};
  return processRoot === undefined ? { compare } : { compare, processRoot };
}

const FLAGS: FlagKinds = Object.freeze({
  window: 'string',
  dir: 'string',
  slot: 'string',
  session: 'string',
  'hung-tool': 'string',
  'hung-model': 'string',
  all: 'boolean',
  vendors: 'boolean',
  json: 'boolean',
  compare: 'boolean',
  process: 'string',
  'process-folder': 'string',
  'process-entry': 'string',
  'jobs-folder': 'string',
});

function layoutFlags(parsed: FlagValues): ProcessLayout | undefined {
  const folder = textFlag(parsed, 'process-folder');
  const entry = textFlag(parsed, 'process-entry');
  const jobs = textFlag(parsed, 'jobs-folder');
  if (folder === undefined || entry === undefined) return undefined;
  if ([folder, entry, jobs].includes('')) return undefined;
  return jobs === undefined ? { folder, entry } : { folder, entry, jobs };
}

export function parseOptions(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Options | undefined {
  const parsed = parseFlags(args, FLAGS);
  if (parsed === undefined) return undefined;
  const window = minutes(textFlag(parsed, 'window'), DEFAULT_WINDOW * MINUTE_MS);
  const hungTool = minutes(textFlag(parsed, 'hung-tool'), DEFAULT_LIMITS.hungTool);
  const hungModel = minutes(textFlag(parsed, 'hung-model'), DEFAULT_LIMITS.hungModel);
  if (window === undefined || hungTool === undefined || hungModel === undefined) return undefined;
  const layout = layoutFlags(parsed);
  if (layout === undefined) return undefined;
  return {
    directory: textFlag(parsed, 'dir') ?? defaultDirectory(env),
    window,
    limits: { ...DEFAULT_LIMITS, hungTool, hungModel },
    slot: textFlag(parsed, 'slot'),
    session: textFlag(parsed, 'session'),
    all: parsed['all'] === true,
    json: parsed['json'] === true,
    vendors: parsed['vendors'] === true,
    ...compareOptions(textFlag(parsed, 'process'), parsed['compare'] === true),
    layout,
  };
}

type Read<A> = SyncResult<A, OtelReportError>;

export type RecordTap = (record: LogRecord) => void;

const eventsOf = (
  entries: readonly HarnessTelemetry[],
  files: readonly string[],
  since: number,
  onRecord: RecordTap | undefined,
): Op<Read<SessionEvent[]>> =>
  op('eventsOf')(async () => {
    const events: SessionEvent[] = [];
    for (const file of files) {
      const read = readLines(file, (line) => {
        if (line === '' || isBefore(line, since)) return;
        for (const record of logRecordsOf(parseLine(line))) {
          if (record.time < since) continue;
          onRecord?.(record);
          const event = sessionEventOf(entries, record);
          if (event !== undefined) events.push(event);
        }
      });
      if (read.kind !== 'ok') return Promise.resolve(read);
    }
    return Promise.resolve(ok(events.toSorted((first, second) => first.time - second.time)));
  });

const compared = (result: Report, options: Options): Op<Report> =>
  op('compared')(async () => {
    const { layout } = options;
    if (options.compare !== true || layout === undefined) return Promise.resolve(result);
    const fallback = options.processRoot === undefined ? defaultProcessRoot() : undefined;
    const root = options.processRoot ?? (fallback?.kind === 'ok' ? fallback.value : '');
    const docs = readProcessDocs(root, layout);
    if (docs.kind !== 'ok') {
      return Promise.resolve({
        ...result,
        compareProblem: `the process files cannot be read under ${root}`,
      });
    }
    return Promise.resolve({
      ...result,
      sessions: withComparison(docs.value, result.sessions, placesOf(layout)),
    });
  });

function compareTail(result: Report, options: Options): readonly string[] {
  if (options.compare !== true) return [];
  if (result.compareProblem !== undefined) return [`compare: ${result.compareProblem}`];
  return comparisonSummary(result.sessions);
}

const allEvents = (
  entries: readonly HarnessTelemetry[],
  files: readonly string[],
  since: number,
  sources: readonly EventSource[],
  onRecord: RecordTap | undefined,
): Op<Read<SessionEvent[]>> =>
  op('allEvents')(async (ctx) => {
    const logged = await ctx.use(eventsOf(entries, files, since, onRecord));
    if (logged.kind !== 'ok') return logged;
    const more: SessionEvent[] = [];
    for (const source of sources) more.push(...(await ctx.use(source(since))));
    return ok([...logged.value, ...more].toSorted((first, second) => first.time - second.time));
  });

const sessionsOf = (
  entries: readonly HarnessTelemetry[],
  options: Options,
  now: number,
  events: readonly SessionEvent[],
): readonly SessionTelemetry[] => {
  const folder = sessionFolder(entries, options.layout, options.prices);
  for (const event of events) folder.add(event);
  return folder
    .sessions(now, options.limits)
    .filter((session) => options.slot === undefined || session.slot === options.slot)
    .filter(
      (session) =>
        options.session === undefined || session.key.sessionID.startsWith(options.session),
    );
};

function pricedOf(options: Options): Pick<Report, 'prices'> {
  return options.prices === undefined ? {} : { prices: { checked: options.prices.checked } };
}

export const report = (
  entries: readonly HarnessTelemetry[],
  options: Options,
  now: number,
  sources: readonly EventSource[] = [],
  onRecord?: RecordTap,
): Op<Read<Report>> =>
  op('report')(async (ctx) => {
    const since = now - options.window;
    const files = logFilesSince(options.directory, since);
    if (files.kind !== 'ok' && sources.length === 0) return files;
    const logs = files.kind === 'ok' ? files.value : [];
    const events = await ctx.use(allEvents(entries, logs, since, sources, onRecord));
    if (events.kind !== 'ok') return events;
    if (logs.length === 0 && events.value.length === 0) {
      return err(
        new OtelReportError({
          message: `no log file changed in the window under ${options.directory}`,
        }),
      );
    }
    const sessions = sessionsOf(entries, options, now, events.value);
    const detail = options.slot !== undefined || options.session !== undefined;
    const slow = detail
      ? await ctx.use(slowExtrasOf(entries, options.directory, since, sessions))
      : undefined;
    const base: Report = {
      now,
      window: options.window,
      files: logs,
      sessions,
      ...pricedOf(options),
    };
    return ok(await ctx.use(compared(slow === undefined ? base : { ...base, slow }, options)));
  });

function vendorText(
  entries: readonly HarnessTelemetry[],
  result: Report,
  options: Options,
): string {
  const rows = vendorRows(entries, result.sessions);
  return options.json ? JSON.stringify(rows, undefined, 1) : vendorTable(rows);
}

export function textOf(
  entries: readonly HarnessTelemetry[],
  result: Report,
  options: Options,
): string {
  if (options.vendors === true) return vendorText(entries, result, options);
  if (options.json) return JSON.stringify(result, undefined, 1);
  if (options.slot !== undefined || options.session !== undefined) {
    return [
      ...result.sessions.map((session) =>
        [
          detailOf(session, result.now, result.slow?.[session.key.sessionID]),
          ...comparisonLines(session.compare, options.layout?.entry ?? ''),
        ].join('\n'),
      ),
      ...(result.compareProblem === undefined ? [] : compareTail(result, options)),
    ].join('\n\n');
  }
  const tail = compareTail(result, options);
  if (options.all) return [tableOf(result.sessions, result.now), ...tail].join('\n');
  const shown = shownSessions(result.sessions);
  const hidden = result.sessions.length - shown.length;
  const table = tableOf(shown, result.now);
  return [
    table,
    ...(hidden === 0 ? [] : [`${String(hidden)} more idle sessions (--all)`]),
    ...tail,
  ].join('\n');
}

export const main = (
  entries: readonly HarnessTelemetry[],
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
): Op<number> =>
  op('otel-report')(async (ctx) => {
    const parsed = parseOptions(args, env);
    if (parsed === undefined) {
      console.error(USAGE);
      return EXIT_USAGE;
    }
    const prices = readPrices(DEFAULT_PRICES);
    const options = prices.kind === 'ok' ? { ...parsed, prices: prices.value } : parsed;
    const result = await ctx.use(report(entries, options, now, harnessSources(entries, env)));
    if (result.kind !== 'ok') {
      const reason = result.kind === 'failure' ? result.error.message : String(result.defect);
      console.error(`${LINE_PREFIX} ${reason}`);
      return EXIT_FAILURE;
    }
    console.log(textOf(entries, result.value, options));
    return EXIT_PASS;
  });
