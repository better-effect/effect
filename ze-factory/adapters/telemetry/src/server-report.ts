import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import { parseOptions } from './otel-report.ts';
import { logRecordsOf } from './otlp.ts';
import { scanWindow } from './scan.ts';
import {
  SERVER_SERVICE,
  serverFolder,
  serverLine,
  serverSpansOf,
  stallOf,
  TOOL_SPAN_PREFIX,
} from './server.ts';
import type { ServerFolder, ServerTelemetry } from './server.ts';

export const SERVER_NO_DATA = 'sources: session-server no-data';

function addStalls(parsed: unknown, since: number, server: ServerFolder): void {
  for (const record of logRecordsOf(parsed)) {
    const stall = record.time >= since ? stallOf(record) : undefined;
    if (stall !== undefined) server.addStall(stall);
  }
}

function addSpans(parsed: unknown, since: number, server: ServerFolder): void {
  for (const span of serverSpansOf(parsed)) {
    if (span.time >= since) server.addSpan(span);
  }
}

export function serverReport(directory: string, since: number): Op<ServerTelemetry | undefined> {
  return op('server-report')(async (ctx) => {
    const server = serverFolder();
    await ctx.use(
      scanWindow(
        directory,
        since,
        (line) => {
          if (line.includes(SERVER_SERVICE)) addStalls(parseLine(line), since, server);
        },
        (line) => {
          if (line.includes(TOOL_SPAN_PREFIX)) addSpans(parseLine(line), since, server);
        },
      ),
    );
    return server.result();
  });
}

export function serverRow(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
): Op<string | undefined> {
  return op('server-row')(async (ctx) => {
    const options = parseOptions(args, env);
    if (options === undefined || options.json) return undefined;
    if (options.slot !== undefined || options.session !== undefined) return undefined;
    const server = await ctx.use(serverReport(options.directory, now - options.window));
    return server === undefined ? SERVER_NO_DATA : serverLine(server);
  });
}
