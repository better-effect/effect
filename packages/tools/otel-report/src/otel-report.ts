import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { logFilesSince, parseLine, readLines } from './airlocks/otel-files.ts';
import { OtelReportError } from './errors.ts';
import { sessionEventOf } from './events.ts';
import type { Limits, SessionEvent, SessionTelemetry } from './model.ts';
import { logRecordsOf } from './otlp.ts';
import { detailOf, shownSessions, tableOf } from './render.ts';
import { DEFAULT_LIMITS, sessionFolder } from './sessions.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'otel-report:';
export const DEFAULT_WINDOW = 120;
export const MILLIS_IN_MINUTE = 60_000;
export const OTEL_HOME_VARIABLE = 'BE_OTEL_HOME';
export const USAGE =
  'usage: otel-report [--window <minutes>] [--dir <folder>] [--slot <id>] [--session <id>] [--hung-tool <minutes>] [--hung-model <minutes>] [--all] [--json]';

export interface Options {
  readonly directory: string;
  readonly window: number;
  readonly limits: Limits;
  readonly slot: string | undefined;
  readonly session: string | undefined;
  readonly all: boolean;
  readonly json: boolean;
}

export interface Report {
  readonly now: number;
  readonly window: number;
  readonly files: readonly string[];
  readonly sessions: readonly SessionTelemetry[];
}

export function defaultDirectory(env: Readonly<Record<string, string | undefined>>): string {
  return env[OTEL_HOME_VARIABLE] ?? join(homedir(), '.better-effect', 'otel');
}

function minutes(value: string | undefined, fallback: number): number | undefined {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed * MILLIS_IN_MINUTE : undefined;
}

export function parseOptions(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Options | undefined {
  const parsed = safeParse(args);
  if (parsed === undefined) return undefined;
  const window = minutes(parsed['window'], DEFAULT_WINDOW * MILLIS_IN_MINUTE);
  const hungTool = minutes(parsed['hung-tool'], DEFAULT_LIMITS.hungTool);
  const hungModel = minutes(parsed['hung-model'], DEFAULT_LIMITS.hungModel);
  if (window === undefined || hungTool === undefined || hungModel === undefined) return undefined;
  return {
    directory: parsed['dir'] ?? defaultDirectory(env),
    window,
    limits: { ...DEFAULT_LIMITS, hungTool, hungModel },
    slot: parsed['slot'],
    session: parsed['session'],
    all: parsed['all'] === 'true',
    json: parsed['json'] === 'true',
  };
}

function safeParse(
  args: readonly string[],
): Readonly<Record<string, string | undefined>> | undefined {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      options: {
        window: { type: 'string' },
        dir: { type: 'string' },
        slot: { type: 'string' },
        session: { type: 'string' },
        'hung-tool': { type: 'string' },
        'hung-model': { type: 'string' },
        all: { type: 'boolean' },
        json: { type: 'boolean' },
      },
      strict: true,
      allowPositionals: false,
    }),
  );
  if (parsed.kind !== 'ok') return undefined;
  const values = parsed.value.values;
  return {
    ...values,
    all: values.all === true ? 'true' : 'false',
    json: values.json === true ? 'true' : 'false',
  };
}

function eventsOf(
  files: readonly string[],
  since: number,
): SyncResult<SessionEvent[], OtelReportError> {
  const events: SessionEvent[] = [];
  for (const file of files) {
    const read = readLines(file, (line) => {
      if (line === '') return;
      for (const record of logRecordsOf(parseLine(line))) {
        if (record.time < since) continue;
        const event = sessionEventOf(record);
        if (event !== undefined) events.push(event);
      }
    });
    if (read.kind !== 'ok') return read;
  }
  return ok(events.toSorted((first, second) => first.time - second.time));
}

export function report(options: Options, now: number): SyncResult<Report, OtelReportError> {
  const since = now - options.window;
  const files = logFilesSince(options.directory, since);
  if (files.kind !== 'ok') return files;
  if (files.value.length === 0) {
    return err(
      new OtelReportError({
        message: `no log file changed in the window under ${options.directory}`,
      }),
    );
  }
  const events = eventsOf(files.value, since);
  if (events.kind !== 'ok') return events;
  const folder = sessionFolder();
  for (const event of events.value) folder.add(event);
  const sessions = folder
    .sessions(now, options.limits)
    .filter((session) => options.slot === undefined || session.slot === options.slot)
    .filter(
      (session) =>
        options.session === undefined || session.key.sessionID.startsWith(options.session),
    );
  return ok({ now, window: options.window, files: files.value, sessions });
}

export function textOf(result: Report, options: Options): string {
  if (options.json) return JSON.stringify(result, undefined, 1);
  if (options.slot !== undefined || options.session !== undefined) {
    return result.sessions.map((session) => detailOf(session, result.now)).join('\n\n');
  }
  if (options.all) return tableOf(result.sessions, result.now);
  const shown = shownSessions(result.sessions);
  const hidden = result.sessions.length - shown.length;
  const table = tableOf(shown, result.now);
  return hidden === 0 ? table : `${table}\n${String(hidden)} more idle sessions (--all)`;
}

export function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
): number {
  const options = parseOptions(args, env);
  if (options === undefined) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const result = report(options, now);
  if (result.kind !== 'ok') {
    const reason = result.kind === 'failure' ? result.error.message : String(result.defect);
    console.error(`${LINE_PREFIX} ${reason}`);
    return EXIT_FAILURE;
  }
  console.log(textOf(result.value, options));
  return EXIT_PASS;
}
