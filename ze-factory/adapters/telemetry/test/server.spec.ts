import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { serverLine, serverReport, serverRow, serverSpansOf, stallOf } from '../src/index.ts';
import type { ServerTelemetry } from '../src/index.ts';
import { RECORDED } from './recorded.ts';

const LAYOUT_ARGS: readonly string[] = [
  '--process-folder',
  'handbook',
  '--process-entry',
  'GUIDE.md',
];

const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const NANOS = 1_000_000n;
const WINDOW = 240 * MINUTE;
const SERVER = 't3code-server';
const ERROR = 2;

const nanos = (minutesAgo: number): string => String(BigInt(NOW - minutesAgo * MINUTE) * NANOS);
const resource = (service: string): unknown => ({
  attributes: [{ key: 'service.name', value: { stringValue: service } }],
});

function logLine(service: string, minutesAgo: number, body: string): string {
  return JSON.stringify({
    resourceLogs: [
      {
        resource: resource(service),
        scopeLogs: [
          { logRecords: [{ timeUnixNano: nanos(minutesAgo), body: { stringValue: body } }] },
        ],
      },
    ],
  });
}

function spanLine(service: string, minutesAgo: number, name: string, code: unknown): string {
  return JSON.stringify({
    resourceSpans: [
      {
        resource: resource(service),
        scopeSpans: [
          {
            spans: [
              {
                name,
                startTimeUnixNano: nanos(minutesAgo),
                ...(code === undefined ? {} : { status: { code } }),
              },
            ],
          },
        ],
      },
    ],
  });
}

describe('[otel-report-server] the row of the session tool server', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'otel-report-server-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function write(name: string, lines: readonly string[]): void {
    writeFileSync(path.join(directory, name), `${lines.join('\n')}\n`);
  }

  async function serverOf(): Promise<ServerTelemetry | undefined> {
    const result = await run(serverReport(directory, NOW - WINDOW));
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value : undefined;
  }

  async function rowOf(args: readonly string[]): Promise<string | undefined> {
    const result = await run(
      serverRow([...LAYOUT_ARGS, '--dir', directory, '--window', '240', ...args], {}, NOW),
    );
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value : undefined;
  }

  it('[OTS-01] reads the length of a stall from a log record of the server, and from no other record', () => {
    const stall = (service: string, body: string): number | undefined =>
      stallOf({ service, time: NOW, body, attributes: {} });
    expect(stall(SERVER, 'event loop stalled for 1234 ms')).toBe(1234);
    expect(stall(SERVER, 'Background Git fetch failed')).toBeUndefined();
    expect(stall('claude-code', 'event loop stalled for 1234 ms')).toBeUndefined();
  });

  it('[OTS-02] reads the tool calls of the server from one OTLP trace line, with the failed ones', () => {
    const parse = (text: string): unknown => JSON.parse(text);
    expect(
      serverSpansOf(parse(spanLine(SERVER, 5, 'mcp.tool.read_issue', undefined))),
    ).toStrictEqual([{ time: NOW - 5 * MINUTE, tool: 'read_issue', failed: false }]);
    expect(serverSpansOf(parse(spanLine(SERVER, 5, 'mcp.tool.link_issue', ERROR)))).toStrictEqual([
      { time: NOW - 5 * MINUTE, tool: 'link_issue', failed: true },
    ]);
    expect(
      serverSpansOf(parse(spanLine(SERVER, 5, 'mcp.tool.link_issue', 'STATUS_CODE_ERROR'))),
    ).toStrictEqual([{ time: NOW - 5 * MINUTE, tool: 'link_issue', failed: true }]);
    expect(serverSpansOf(parse(spanLine(SERVER, 5, 'runGitCommand', ERROR)))).toStrictEqual([]);
    expect(
      serverSpansOf(parse(spanLine('opencode', 5, 'mcp.tool.read_issue', ERROR))),
    ).toStrictEqual([]);
  });

  it('[OTS-03] counts the stalls and the tool calls of the window, and drops the ones before it', async () => {
    write('logs.jsonl', [
      logLine(SERVER, 5, 'event loop stalled for 800 ms'),
      logLine(SERVER, 9, 'event loop stalled for 2500 ms'),
      logLine(SERVER, 300, 'event loop stalled for 9000 ms'),
    ]);
    write('traces.jsonl', [
      spanLine(SERVER, 4, 'mcp.tool.read_issue', undefined),
      spanLine(SERVER, 6, 'mcp.tool.link_issue', ERROR),
      spanLine(SERVER, 7, 'mcp.tool.link_issue', ERROR),
      spanLine(SERVER, 8, 'mcp.tool.comment_on_issue', ERROR),
      spanLine(SERVER, 300, 'mcp.tool.read_issue', ERROR),
    ]);
    expect(await serverOf()).toStrictEqual({
      stalls: 2,
      longestStall: 2500,
      toolCalls: 4,
      toolErrors: 3,
      failedTools: ['link_issue x2', 'comment_on_issue x1'],
    });
  });

  it('[OTS-04] gives no row when the window holds no record of the server, or when the folder cannot be read', async () => {
    write('logs.jsonl', [logLine('claude-code', 5, 'event')]);
    expect(await serverOf()).toBeUndefined();
    const missing = await run(serverReport(path.join(directory, 'none'), NOW - WINDOW));
    expect(missing).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[OTS-05] prints the row as one line', () => {
    expect(
      serverLine({
        stalls: 2,
        longestStall: 2500,
        toolCalls: 4,
        toolErrors: 3,
        failedTools: ['link_issue x2', 'comment_on_issue x1'],
      }),
    ).toBe(
      'T3 server: 2 event-loop stalls (longest 2.5 s), 4 tool calls, 3 failed (link_issue x2, comment_on_issue x1)',
    );
    expect(
      serverLine({ stalls: 0, longestStall: 0, toolCalls: 7, toolErrors: 0, failedTools: [] }),
    ).toBe('T3 server: no event-loop stall, 7 tool calls, none failed');
  });

  it('[OTS-06] gives the row for the table, and none for one slot, one session, the JSON form or bad flags', async () => {
    write('logs.jsonl', [logLine(SERVER, 5, 'event loop stalled for 800 ms')]);
    expect(await rowOf([])).toBe(
      'T3 server: 1 event-loop stall (longest 0.8 s), 0 tool calls, none failed',
    );
    expect(await rowOf(['--all'])).toBe(await rowOf([]));
    expect(await rowOf(['--slot', 'worker-1'])).toBeUndefined();
    expect(await rowOf(['--session', 'abc'])).toBeUndefined();
    expect(await rowOf(['--json'])).toBeUndefined();
    expect(await rowOf(['--no-such-flag'])).toBeUndefined();
  });

  it('[OTS-08] names the missing record of the session server in the table, and keeps the JSON form and one slot without a row', async () => {
    write('logs.jsonl', [logLine('claude-code', 5, 'event')]);
    expect(await rowOf([])).toBe('sources: session-server no-data');
    expect(await rowOf(['--json'])).toBeUndefined();
    expect(await rowOf(['--slot', 'worker-1'])).toBeUndefined();
  });

  it('[OTS-07] reads the stalls and the tool calls of the T3 server from the recorded logs and traces', async () => {
    const result = await run(serverReport(RECORDED, NOW - WINDOW));
    expect(result.kind).toBe('ok');
    const server = result.kind === 'ok' ? result.value : undefined;
    expect(server).toStrictEqual({
      stalls: 4,
      longestStall: 2949,
      toolCalls: 1,
      toolErrors: 0,
      failedTools: [],
    });
    if (server === undefined) return;
    expect(serverLine(server)).toBe(
      'T3 server: 4 event-loop stalls (longest 2.949 s), 1 tool call, none failed',
    );
  });
});
