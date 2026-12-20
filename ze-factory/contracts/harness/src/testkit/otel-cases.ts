import path from 'node:path';
import { err, ok, run, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessPlugin } from '../contract.ts';
import { OtelReportError } from '../otel/index.ts';
import type { LogRecord, SessionFiles, UsageFiles } from '../otel/index.ts';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from './memory-system.ts';
import type { MemorySetup } from './memory-system.ts';

export interface KitOtel {
  readonly seed: Readonly<Record<string, string>>;
  readonly records: readonly LogRecord[];
  readonly lines: readonly unknown[];
  readonly foreignServices: readonly string[];
}

const KIT_SESSION = 'kit-session';
const PROCESS_NAME: Readonly<RegExp> = Object.freeze(/^[\w.-]+$/u);
const HOSTILE_SESSIONS: readonly string[] = Object.freeze([
  KIT_SESSION,
  '../../../etc/passwd',
  "x' or 1=1",
]);
const MALFORMED_RECORDS: readonly LogRecord[] = Object.freeze([
  Object.freeze({ service: '', time: 0, body: '', attributes: Object.freeze({}) }),
  Object.freeze({
    service: 'kit',
    time: -1,
    body: '',
    attributes: Object.freeze({
      'event.name': 7,
      'session.id': true,
      model: false,
      input_tokens: 'many',
    }),
  }),
]);
const MALFORMED_LINES: readonly unknown[] = Object.freeze([
  undefined,
  null,
  'text',
  7,
  Object.freeze([]),
  Object.freeze({}),
  Object.freeze({ resourceSpans: 'x' }),
  Object.freeze({
    resourceSpans: Object.freeze([
      7,
      Object.freeze({
        scopeSpans: Object.freeze([Object.freeze({ spans: Object.freeze([null, 'x']) })]),
      }),
    ]),
  }),
]);

const ENGINE_FILES = `${MEMORY_HOME}/.better-effect/`;

interface OtelCase {
  readonly index: number;
  readonly name: string;
  readonly check: () => Promise<string | undefined>;
}

async function failedStep(step: Op<void, unknown>, name: string): Promise<string | undefined> {
  return (await run(step)).kind === 'ok' ? undefined : `${name} failed`;
}

function bedOf(plugin: HarnessPlugin, seed: Readonly<Record<string, string>>): MemorySetup {
  return memorySetup(seed, {
    executable: (target) => target === `${MEMORY_BIN}/${plugin.install.command}`,
  });
}

function userFiles(files: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  return new Map([...files].filter(([file]) => !file.startsWith(ENGINE_FILES)));
}

function drift(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): string | undefined {
  for (const file of [...new Set([...before.keys(), ...after.keys()])].toSorted()) {
    if (before.has(file) && after.get(file) !== before.get(file))
      return `disable did not give back ${file}`;
    if (!before.has(file)) return `disable left the new file ${file}`;
  }
  return undefined;
}

function namesCase(plugin: HarnessPlugin): string | undefined {
  const { telemetry, usage } = plugin;
  if (telemetry.id !== plugin.id) return `the telemetry id ${telemetry.id} is not ${plugin.id}`;
  if (telemetry.displayName !== plugin.displayName)
    return `the telemetry name ${telemetry.displayName} is not ${plugin.displayName}`;
  if (usage.harness !== plugin.id) return `the usage harness ${usage.harness} is not ${plugin.id}`;
  return usage.vendor.trim() === '' ? 'the usage vendor is blank' : undefined;
}

async function blankCheckCase(plugin: HarnessPlugin): Promise<string | undefined> {
  const bed = bedOf(plugin, {});
  const failed = await failedStep(plugin.telemetry.check(bed.setup), 'the check on a blank home');
  if (failed !== undefined) return failed;
  const named = bed.lines.some(
    (line) => line.startsWith('FAIL ') && line.includes(plugin.displayName),
  );
  return named && bed.setup.report.failed
    ? undefined
    : `the check on a blank home printed ${JSON.stringify(bed.lines)}, not a FAIL line that names ${plugin.displayName}`;
}

async function secondEnableCase(
  plugin: HarnessPlugin,
  bed: MemorySetup,
): Promise<string | undefined> {
  const after = JSON.stringify([...bed.files.entries()]);
  bed.lines.length = 0;
  const again = await failedStep(plugin.telemetry.enable(bed.setup), 'the second enable');
  if (again !== undefined) return again;
  if (bed.lines.length > 0) return `the second enable printed ${JSON.stringify(bed.lines)}`;
  return JSON.stringify([...bed.files.entries()]) === after
    ? undefined
    : 'the second enable wrote a file';
}

async function enableCase(
  plugin: HarnessPlugin,
  seed: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const bed = bedOf(plugin, seed);
  const { telemetry } = plugin;
  const start = JSON.stringify([...userFiles(bed.files)]);
  const enabled = await failedStep(telemetry.enable(bed.setup), 'the enable');
  if (enabled !== undefined) return enabled;
  if (JSON.stringify([...userFiles(bed.files)]) === start)
    return 'the enable changed no file outside the engine folder';
  bed.lines.length = 0;
  const checked = await failedStep(telemetry.check(bed.setup), 'the check after enable');
  if (checked !== undefined) return checked;
  const passed = bed.lines.length === 1 && bed.lines[0]?.startsWith(`OK   ${plugin.displayName}`);
  if (passed !== true || bed.setup.report.failed)
    return `the check after enable printed ${JSON.stringify(bed.lines)}`;
  return secondEnableCase(plugin, bed);
}

async function restoreCase(
  plugin: HarnessPlugin,
  seed: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const bed = bedOf(plugin, seed);
  const start = userFiles(bed.files);
  const enabled = await failedStep(plugin.telemetry.enable(bed.setup), 'the enable');
  if (enabled !== undefined) return enabled;
  const disabled = await failedStep(plugin.telemetry.disable(bed.setup), 'the disable');
  if (disabled !== undefined) return disabled;
  return drift(start, userFiles(bed.files));
}

async function blankHomeCase(plugin: HarnessPlugin): Promise<string | undefined> {
  const bed = bedOf(plugin, {});
  const enabled = await failedStep(
    plugin.telemetry.enable(bed.setup),
    'the enable on a blank home',
  );
  if (enabled !== undefined) return enabled;
  if (userFiles(bed.files).size === 0) return 'the enable on a blank home wrote no file';
  const disabled = await failedStep(
    plugin.telemetry.disable(bed.setup),
    'the disable on a blank home',
  );
  if (disabled !== undefined) return disabled;
  const [left] = [...userFiles(bed.files).keys()];
  return left === undefined ? undefined : `disable left the file ${left} on a blank home`;
}

function recordingFiles(touched: string[]): UsageFiles {
  const missing = (file: string): OtelReportError =>
    new OtelReportError({ message: `the kit has no store at ${file}` });
  return {
    queryRows: (file) => {
      touched.push(file);
      return err(missing(file));
    },
    nestedFiles: (root) => {
      touched.push(root);
      return ok([]);
    },
    readLines: (file) => {
      touched.push(file);
      return err(missing(file));
    },
  };
}

async function usageCase(plugin: HarnessPlugin): Promise<string | undefined> {
  const touched: string[] = [];
  const files = recordingFiles(touched);
  if (plugin.usage.sources({}, files).length > 0) return 'a usage source exists without a home';
  for (const source of plugin.usage.sources({ HOME: MEMORY_HOME }, files)) {
    const result = await run(source(0));
    if (result.kind !== 'ok' || result.value.length > 0)
      return 'a usage source gives events for an absent store';
  }
  const outside = touched.find((file) => !file.startsWith(`${MEMORY_HOME}/`));
  return outside === undefined ? undefined : `a usage source touched ${outside}, outside the home`;
}

function logsCase(plugin: HarnessPlugin, records: readonly LogRecord[]): string | undefined {
  const { logs } = plugin.usage;
  if (logs === undefined)
    return records.length > 0
      ? 'the fixture has log records and the plugin has no log reader'
      : undefined;
  if (records.length === 0) return 'the plugin has a log reader and the fixture has no log record';
  for (const record of records) {
    const event = logs.event(record, KIT_SESSION);
    if (event.key.harness !== plugin.id)
      return `a log event carries the harness ${event.key.harness}, not ${plugin.id}`;
    const usage = logs.usage(record);
    if (usage !== undefined && usage.harness !== plugin.id)
      return `a log usage row carries the harness ${usage.harness}, not ${plugin.id}`;
    if (usage !== undefined && logs.marks.length === 0)
      return 'the log reader gives usage rows and lists no mark';
  }
  return undefined;
}

function tracesCase(plugin: HarnessPlugin, lines: readonly unknown[]): string | undefined {
  const { traces } = plugin.usage;
  if (traces === undefined)
    return lines.length > 0
      ? 'the fixture has trace lines and the plugin has no trace reader'
      : undefined;
  if (lines.length === 0) return 'the plugin has a trace reader and the fixture has no trace line';
  for (const line of lines) {
    const rows = traces.usage(line);
    const other = rows.find((row) => row.harness !== plugin.id);
    if (other !== undefined)
      return `a trace usage row carries the harness ${other.harness}, not ${plugin.id}`;
    if (rows.length > 0 && traces.marks.length === 0)
      return 'the trace reader gives usage rows and lists no mark';
  }
  return undefined;
}

function readersCase(plugin: HarnessPlugin, otel: KitOtel): string | undefined {
  return logsCase(plugin, otel.records) ?? tracesCase(plugin, otel.lines);
}

function traceServiceCase(plugin: HarnessPlugin, foreign: readonly string[]): string | undefined {
  const { traces, services } = plugin.usage;
  if (traces === undefined) return undefined;
  if (!services.includes(traces.service))
    return `the trace service ${traces.service} is not one of the services of the entry`;
  return foreign.includes(traces.service)
    ? `the trace reader takes the service ${traces.service} of another harness`
    : undefined;
}

function logServiceCase(plugin: HarnessPlugin, foreign: readonly string[]): string | undefined {
  const { logs, services } = plugin.usage;
  if (logs === undefined) return undefined;
  const lost = services.find((service) => !logs.ownsService(service));
  if (lost !== undefined) return `the log reader does not own its own service ${lost}`;
  const taken = foreign.find((service) => logs.ownsService(service));
  return taken === undefined
    ? undefined
    : `the log reader owns the service ${taken} of another harness`;
}

function servicesCase(plugin: HarnessPlugin, foreign: readonly string[]): string | undefined {
  const { logs, traces, services } = plugin.usage;
  if ((logs !== undefined || traces !== undefined) && services.length === 0)
    return 'the usage entry has a reader and lists no service';
  return traceServiceCase(plugin, foreign) ?? logServiceCase(plugin, foreign);
}

function malformedLogs(plugin: HarnessPlugin): string | undefined {
  const { logs } = plugin.usage;
  if (logs === undefined) return undefined;
  for (const record of MALFORMED_RECORDS) {
    const event = settleSync(() => logs.event(record, KIT_SESSION));
    if (event.kind !== 'ok') return 'the log event reader threw on a malformed record';
    if (event.value.key.harness !== plugin.id)
      return `a log event of a malformed record carries the harness ${event.value.key.harness}, not ${plugin.id}`;
    const usage = settleSync(() => logs.usage(record));
    if (usage.kind !== 'ok') return 'the log usage reader threw on a malformed record';
    if (usage.value !== undefined) return 'the log usage reader gives a row for a malformed record';
  }
  return undefined;
}

function malformedTraces(plugin: HarnessPlugin): string | undefined {
  const { traces } = plugin.usage;
  if (traces === undefined) return undefined;
  for (const line of MALFORMED_LINES) {
    const rows = settleSync(() => traces.usage(line));
    if (rows.kind !== 'ok') return 'the trace usage reader threw on a malformed line';
    if (rows.value.length > 0) return 'the trace usage reader gives a row for a malformed line';
  }
  return undefined;
}

function malformedCase(plugin: HarnessPlugin): string | undefined {
  return malformedLogs(plugin) ?? malformedTraces(plugin);
}

function recordingSession(touched: string[], queries: string[], present: boolean): SessionFiles {
  return {
    exists: (file) => {
      touched.push(file);
      return present;
    },
    list: (folder) => {
      touched.push(folder);
      return present ? ['kit-folder', 'kit-file.jsonl'] : [];
    },
    head: (file) => {
      touched.push(file);
      return '';
    },
    queryDirectory: (database, sql) => {
      touched.push(database);
      queries.push(sql);
      return undefined;
    },
  };
}

function filesCase(plugin: HarnessPlugin): string | undefined {
  const { processNames, sessionDirectory } = plugin.usage;
  if (processNames.length === 0) return 'the usage entry lists no process name';
  const bad = processNames.find((name) => !PROCESS_NAME.test(name));
  if (bad !== undefined)
    return `the process name ${JSON.stringify(bad)} is not a plain command name`;
  const absent = sessionDirectory(recordingSession([], [], false), MEMORY_HOME, KIT_SESSION, 0);
  if (absent !== undefined) return `a session directory ${absent} is found in an absent store`;
  const touched: string[] = [];
  const queries: string[] = [];
  const present = recordingSession(touched, queries, true);
  for (const session of HOSTILE_SESSIONS) sessionDirectory(present, MEMORY_HOME, session, 0);
  const outside = touched.find((file) => !path.normalize(file).startsWith(`${MEMORY_HOME}/`));
  if (outside !== undefined) return `a session lookup touched ${outside}, outside the home`;
  const injected = queries.find((sql) =>
    HOSTILE_SESSIONS.slice(1).some((text) => sql.includes(text)),
  );
  return injected === undefined
    ? undefined
    : `a session lookup sent the session text to a query: ${injected}`;
}

export function otelCases(plugin: HarnessPlugin, otel: KitOtel): readonly OtelCase[] {
  const { seed } = otel;
  return [
    {
      index: 12,
      name: 'the telemetry target and the usage entry carry the id and the display name of the plugin',
      check: async () => Promise.resolve(namesCase(plugin)),
    },
    {
      index: 13,
      name: 'the telemetry check on a blank home fails with a line that names the harness',
      check: async () => blankCheckCase(plugin),
    },
    {
      index: 14,
      name: 'the telemetry enable changes a file, the check then passes, and a second enable writes nothing',
      check: async () => enableCase(plugin, seed),
    },
    {
      index: 15,
      name: 'the telemetry disable after enable gives every file back byte for byte and leaves no new file',
      check: async () => restoreCase(plugin, seed),
    },
    {
      index: 16,
      name: 'the usage sources give no event for an absent store and touch no path outside the home',
      check: async () => usageCase(plugin),
    },
    {
      index: 17,
      name: 'the telemetry enable then disable on a blank home leaves no file behind',
      check: async () => blankHomeCase(plugin),
    },
    {
      index: 18,
      name: 'every event and usage row that the readers give for the sample records carries the harness id of the plugin',
      check: async () => Promise.resolve(readersCase(plugin, otel)),
    },
    {
      index: 19,
      name: 'the log reader owns the services of the plugin and none of the services of another harness',
      check: async () => Promise.resolve(servicesCase(plugin, otel.foreignServices)),
    },
    {
      index: 20,
      name: 'the readers give an event of the plugin or no usage for a malformed record and do not throw',
      check: async () => Promise.resolve(malformedCase(plugin)),
    },
    {
      index: 21,
      name: 'the process names are plain command names, and the session lookup finds nothing in an absent store and stays inside the home',
      check: async () => Promise.resolve(filesCase(plugin)),
    },
  ];
}
