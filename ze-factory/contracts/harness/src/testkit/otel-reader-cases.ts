import { settleSync } from '@better-effect/kernel';
import type { HarnessPlugin } from '../contract.ts';
import type { LogReader, LogRecord } from '../otel/index.ts';

export const KIT_SESSION = 'kit-session';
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

function logsCase(plugin: HarnessPlugin, records: readonly LogRecord[]): string | undefined {
  const { logs } = plugin.usage;
  if (logs === undefined)
    return records.length > 0
      ? 'the fixture has log records and the plugin has no log reader'
      : undefined;
  if (records.length === 0) return 'the plugin has a log reader and the fixture has no log record';
  for (const record of records) {
    const reason = logRecordCase(plugin, logs, record);
    if (reason !== undefined) return reason;
  }
  return undefined;
}

function logRecordCase(
  plugin: HarnessPlugin,
  logs: LogReader,
  record: LogRecord,
): string | undefined {
  const event = settleSync(() => logs.event(record, KIT_SESSION));
  if (event.kind !== 'ok') return 'the log event reader threw on a sample record';
  if (event.value.key.harness !== plugin.id)
    return `a log event carries the harness ${event.value.key.harness}, not ${plugin.id}`;
  const found = settleSync(() => logs.usage(record));
  if (found.kind !== 'ok') return 'the log usage reader threw on a sample record';
  const usage = found.value;
  if (usage !== undefined && usage.harness !== plugin.id)
    return `a log usage row carries the harness ${usage.harness}, not ${plugin.id}`;
  if (usage !== undefined && logs.marks.length === 0)
    return 'the log reader gives usage rows and lists no mark';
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
    const read = settleSync(() => traces.usage(line));
    if (read.kind !== 'ok') return 'the trace usage reader threw on a sample line';
    const rows = read.value;
    const other = rows.find((row) => row.harness !== plugin.id);
    if (other !== undefined)
      return `a trace usage row carries the harness ${other.harness}, not ${plugin.id}`;
    if (rows.length > 0 && traces.marks.length === 0)
      return 'the trace reader gives usage rows and lists no mark';
  }
  return undefined;
}

export function readersCase(
  plugin: HarnessPlugin,
  records: readonly LogRecord[],
  lines: readonly unknown[],
): string | undefined {
  return logsCase(plugin, records) ?? tracesCase(plugin, lines);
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

export function servicesCase(
  plugin: HarnessPlugin,
  foreign: readonly string[],
): string | undefined {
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

export function malformedCase(plugin: HarnessPlugin): string | undefined {
  return malformedLogs(plugin) ?? malformedTraces(plugin);
}
