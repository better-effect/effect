import path from 'node:path';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessPlugin } from '../contract.ts';
import { OtelReportError } from '../otel/index.ts';
import type { LogRecord, SessionFiles, UsageFiles } from '../otel/index.ts';
import { KIT_SESSION, malformedCase, readersCase, servicesCase } from './otel-reader-cases.ts';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from './memory-system.ts';
import type { MemorySetup } from './memory-system.ts';
import { PROCESS_NAME } from './program-cases.ts';

export interface KitOtel {
  readonly seed: Readonly<Record<string, string>>;
  readonly records: readonly LogRecord[];
  readonly lines: readonly unknown[];
  readonly foreignServices: readonly string[];
}

const HOSTILE_SESSIONS: readonly string[] = Object.freeze([
  KIT_SESSION,
  '../../../etc/passwd',
  "x' or 1=1",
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
    executable: (target) => target === `${MEMORY_BIN}/${plugin.install.binary}`,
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
  const [left] = [...userFiles(bed.files)].filter(([, text]) => !['', '{}'].includes(text.trim()));
  return left === undefined
    ? undefined
    : `disable left settings in the file ${left[0]} on a blank home`;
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
    realPath: (target) => {
      touched.push(target);
      return err(missing(target));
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
      name: 'the telemetry enable then disable on a blank home leaves only empty files behind',
      check: async () => blankHomeCase(plugin),
    },
    {
      index: 18,
      name: 'every event and usage row that the readers give for the sample records carries the harness id of the plugin',
      check: async () => Promise.resolve(readersCase(plugin, otel.records, otel.lines)),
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
