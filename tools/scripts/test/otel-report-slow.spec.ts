import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  report,
  sessionSpansOf,
  slowestSpans,
  spanLines,
  t3Text,
  textOf,
  toolSpansIn,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type {
  Options,
  Report,
  SlowSpan,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { RECORDED, recordedLines } from './support/otel-recorded.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const MINUTE = 60_000;
const NANOS = 1_000_000n;
const WINDOW = 240 * MINUTE;
const BRIEF = 'First run: git fetch. Then: you are worker worker-13, model m. Work unattended.';
const SESSION = 's1aaaaaaaaaa';

type Value = string | number;

interface SpanInput {
  readonly name: string;
  readonly minutesAgo: number;
  readonly millis: number;
  readonly attributes?: Readonly<Record<string, Value>>;
}

function attributesOf(values: Readonly<Record<string, Value>>): readonly unknown[] {
  return Object.entries(values).map(([key, value]) =>
    typeof value === 'number'
      ? { key, value: { intValue: String(value) } }
      : { key, value: { stringValue: value } },
  );
}

function nanosAt(time: number): string {
  return String(BigInt(time) * NANOS);
}

function traceLine(service: string, spans: readonly SpanInput[]): string {
  return JSON.stringify({
    resourceSpans: [
      {
        resource: { attributes: attributesOf({ 'service.name': service }) },
        scopeSpans: [
          {
            spans: spans.map((input) => {
              const start = NOW - input.minutesAgo * MINUTE;
              return {
                name: input.name,
                startTimeUnixNano: nanosAt(start),
                endTimeUnixNano: nanosAt(start + input.millis),
                attributes: attributesOf(input.attributes ?? {}),
              };
            }),
          },
        ],
      },
    ],
  });
}

function logLine(service: string, records: readonly unknown[]): string {
  return JSON.stringify({
    resourceLogs: [
      {
        resource: { attributes: attributesOf({ 'service.name': service }) },
        scopeLogs: [{ logRecords: records }],
      },
    ],
  });
}

function logRecord(minutesAgo: number, body: string, values: Readonly<Record<string, Value>>) {
  return {
    timeUnixNano: nanosAt(NOW - minutesAgo * MINUTE),
    body: { stringValue: body },
    attributes: attributesOf(values),
  };
}

function parsedLine(text: string): unknown {
  const value: unknown = JSON.parse(text);
  return value;
}

function span(name: string, duration: number, start = NOW): SlowSpan {
  return { service: 'opencode', name, start, duration };
}

describe('[otel-report-slow] the full slow line of one session', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'otel-report-slow-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function options(more: Partial<Options> = {}): Options {
    return {
      layout: { folder: 'ai-sdlc', entry: 'AGENTS.md' },
      directory,
      window: WINDOW,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: false,
      json: false,
      ...more,
    };
  }

  async function reportOf(more: Partial<Options>): Promise<Report | undefined> {
    const outer = await run(report(ENTRIES, options(more), NOW));
    if (outer.kind !== 'ok') return undefined;
    return outer.value.kind === 'ok' ? outer.value.value : undefined;
  }

  it('[SLW-01] reads the OpenCode spans of one session by its session id, with their durations', () => {
    const line = parsedLine(
      traceLine('opencode', [
        {
          name: 'Tool.execute',
          minutesAgo: 10,
          millis: 2500,
          attributes: { 'session.id': 'ses_a' },
        },
        { name: 'LLM.stream', minutesAgo: 9, millis: 900, attributes: { 'session.id': 'ses_a' } },
        {
          name: 'Tool.execute',
          minutesAgo: 8,
          millis: 7000,
          attributes: { 'session.id': 'ses_b' },
        },
      ]),
    );
    expect(sessionSpansOf(['opencode'], line, 'ses_a')).toStrictEqual([
      { service: 'opencode', name: 'Tool.execute', start: NOW - 10 * MINUTE, duration: 2500 },
      { service: 'opencode', name: 'LLM.stream', start: NOW - 9 * MINUTE, duration: 900 },
    ]);
    const other = parsedLine(
      traceLine('t3code-server', [
        {
          name: 'sql.transaction',
          minutesAgo: 10,
          millis: 900,
          attributes: { 'session.id': 'ses_a' },
        },
      ]),
    );
    expect(sessionSpansOf(['opencode'], other, 'ses_a')).toStrictEqual([]);
  });

  it('[SLW-02] reads the tool spans of the T3 server that start and end inside the window of a session', () => {
    const line = parsedLine(
      traceLine('t3code-server', [
        { name: 'mcp.tool.read_issue', minutesAgo: 20, millis: 1500 },
        { name: 'mcp.tool.link_issue', minutesAgo: 40, millis: 500 },
        { name: 'sql.transaction', minutesAgo: 20, millis: 3000 },
      ]),
    );
    expect(toolSpansIn(line, NOW - 30 * MINUTE, NOW)).toStrictEqual([
      {
        service: 't3code-server',
        name: 'mcp.tool.read_issue',
        start: NOW - 20 * MINUTE,
        duration: 1500,
      },
    ]);
  });

  it('[SLW-03] keeps the 10 slowest spans, the slowest first', () => {
    const spans = Array.from({ length: 12 }, (_, index) => span(`s${String(index)}`, index * 100));
    const slowest = slowestSpans(spans);
    expect(slowest).toHaveLength(10);
    expect(slowest[0]?.name).toBe('s11');
    expect(slowest[9]?.name).toBe('s2');
    expect(slowestSpans(spans, 2).map((item) => item.name)).toStrictEqual(['s11', 's10']);
  });

  it('[SLW-04] gives the T3 share of a session from the event-loop stalls inside its window', () => {
    const from = NOW - MINUTE;
    const stalls = [
      { time: NOW - 30_000, millis: 2500 },
      { time: NOW - 10_000, millis: 800 },
      { time: NOW - 5 * MINUTE, millis: 9000 },
    ];
    expect(t3Text(stalls, from, NOW)).toBe(', t3 6% (2 stalls, longest 2.5 s)');
    expect(t3Text([{ time: NOW - 30_000, millis: 1200 }], from, NOW)).toBe(
      ', t3 2% (1 stall, longest 1.2 s)',
    );
    expect(t3Text([], from, NOW)).toBe('');
  });

  it('[SLW-05] prints one line for each slow span', () => {
    expect(
      spanLines([
        span('Tool.execute', 2500),
        { service: 't3code-server', name: 'mcp.tool.read_issue', start: NOW, duration: 1500 },
      ]),
    ).toStrictEqual([
      '    2.5 s  opencode  Tool.execute',
      '    1.5 s  t3code-server  mcp.tool.read_issue',
    ]);
  });

  it('[SLW-06] the detail of one slot holds the T3 share in its slow line and the slowest spans under it', async () => {
    writeFileSync(
      path.join(directory, 'logs.jsonl'),
      `${[
        logLine('claude-code', [
          logRecord(30, 'event', {
            'session.id': SESSION,
            'event.name': 'user_prompt',
            prompt: BRIEF,
          }),
          logRecord(5, 'event', { 'session.id': SESSION, 'event.name': 'api_request', model: 'm' }),
        ]),
        logLine('t3code-server', [logRecord(20, 'event loop stalled for 3000 ms', {})]),
      ].join('\n')}\n`,
    );
    writeFileSync(
      path.join(directory, 'traces.jsonl'),
      `${traceLine('t3code-server', [{ name: 'mcp.tool.read_issue', minutesAgo: 15, millis: 4000 }])}\n`,
    );
    const result = await reportOf({ slot: 'worker-13' });
    expect(result?.slow?.[SESSION]).toStrictEqual({
      stalls: [{ time: NOW - 20 * MINUTE, millis: 3000 }],
      spans: [
        {
          service: 't3code-server',
          name: 'mcp.tool.read_issue',
          start: NOW - 15 * MINUTE,
          duration: 4000,
        },
      ],
    });
    if (result === undefined) return;
    const detail = textOf(ENTRIES, result, options({ slot: 'worker-13' }));
    expect(detail).toMatch(/ {2}slow: model \d+%.*, t3 \d+% \(1 stall, longest 3\.0 s\)/u);
    expect(detail).toContain('    4.0 s  t3code-server  mcp.tool.read_issue');
    const table = await reportOf({});
    expect(table?.slow).toBeUndefined();
  });

  it('[SLW-07] reads the slow spans of one OpenCode session and of the T3 server from the recorded traces', async () => {
    const lines = recordedLines('traces.jsonl');
    const opencode = lines.flatMap((line) => sessionSpansOf(['opencode'], line, 's-23'));
    expect(opencode.map((item) => [item.name, item.duration])).toStrictEqual([
      ['SessionRunnerModel.select', 1],
      ['SessionContext.load', 1],
      ['SessionRunner.advanceToStep', 11],
      ['SessionRunner.drain', 11],
    ]);
    const from = Date.parse('2026-12-16T09:48:00Z');
    const server = lines.flatMap((line) => toolSpansIn(line, from, NOW));
    expect(server.map((item) => [item.service, item.name, item.duration])).toStrictEqual([
      ['t3code-server', 'mcp.tool.t3_thread_wait', 45_013],
    ]);
    expect(slowestSpans([...opencode, ...server])[0]?.name).toBe('mcp.tool.t3_thread_wait');
    const result = await reportOf({ directory: RECORDED, slot: 'worker-7' });
    expect(result?.sessions.map((item) => item.key.sessionID)).toStrictEqual(['s-9']);
    expect(result?.slow).toStrictEqual({ 's-9': { stalls: [], spans: [] } });
  });
});
