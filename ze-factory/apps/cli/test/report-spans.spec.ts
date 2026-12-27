import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { err, ok } from '@better-effect/kernel';
import { ToolIoError } from '@better-effect/tools-io';
import { OtelReportError } from '@better-effect/tools-otel-report';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { describe, expect, it } from '@rstest/core';
import type { SpanOut } from '../src/cli-types.ts';
import { SPAN_OUT } from '../src/report-spans.ts';
import { filesOf, started, USER_HOME } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const LOG = `${USER_HOME}/.better-effect/agent-director/events.jsonl`;
const WINDOW = ['--from', '2026-12-18T09:00:00Z', '--to', '2026-12-18T10:00:00Z'];
const LINES = `${JSON.stringify({
  at: '2026-12-18T09:55:00.000Z',
  slot: 'w1',
  runId: 'octo/mbp/w1@20261218T093000Z',
  event: 'run-ended',
  detail: { outcome: 'handed-off', cause: null, state: 'red', issue: 7 },
})}\nbroken\n`;

interface Out extends SpanOut {
  readonly sent: string[];
  readonly saved: (readonly [string, string])[];
}

function outOf(over: Partial<SpanOut> = {}): Out {
  const sent: string[] = [];
  const saved: (readonly [string, string])[] = [];
  return {
    sent,
    saved,
    send: (bodies) => async () => {
      sent.push(...bodies);
      return Promise.resolve(ok('http://127.0.0.1:4318/v1/traces'));
    },
    save: (file, text) => {
      saved.push([file, text]);
      return ok(undefined);
    },
    ...over,
  };
}

async function spansRun(
  args: readonly string[],
  spans: SpanOut,
  texts: Readonly<Record<string, string>> = { [LOG]: LINES },
): Promise<Started> {
  return await started(['--report', ...args], [], { files: filesOf(texts), spans });
}

function endOf(found: Started): unknown {
  return found.result.kind === 'ok'
    ? found.result.value
    : unreachable(`the run ended as ${found.result.kind}`);
}

describe('--report --otlp and --otlp-file: unit tests generated from this BDD description: Given the event log of the home folder, When the spans of a window are asked for, Then they go to the collector or into a new file, one line says how many they are and where they went, no report is printed, nothing else is written or started, and a problem is one line and exit 1', () => {
  it('[RSP-01] --otlp sends the spans of the window and prints one line (valid)', async () => {
    const out = outOf();
    const found = await spansRun([...WINDOW, '--otlp'], out);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    expect(found.prompter.said).toStrictEqual([
      'report spans: 2026-12-18T09:00:00.000Z to 2026-12-18T10:00:00.000Z, 1 spans in 1 traces, 0 traces with no end yet, 0 traces left out because the director sent them live, unreadable: 1; sent to http://127.0.0.1:4318/v1/traces',
    ]);
    expect(out.sent).toHaveLength(1);
    expect(out.sent[0]).toContain('"name":"run red"');
    expect(out.saved).toStrictEqual([]);
    expect([found.commands, found.repositories, found.files.written]).toStrictEqual([[], [], []]);
  });

  it('[RSP-02] --otlp-file writes one request on each line, to a path from the current folder, and sends nothing (valid)', async () => {
    const out = outOf();
    const found = await spansRun([...WINDOW, '--otlp-file', 'spans.jsonl'], out);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    const file = `${SAMPLE_MAIN_CLONE}/spans.jsonl`;
    expect(found.prompter.said.join('\n')).toContain(`; written to ${file}`);
    expect(out.saved.map(([name]) => name)).toStrictEqual([file]);
    expect(out.saved[0]?.[1]).toMatch(/^\{"resourceSpans":.*\}\n$/u);
    expect(out.sent).toStrictEqual([]);
  });

  it('[RSP-03] a file that exists is never written over, and a file that cannot be written is told (invalid)', async () => {
    const out = outOf();
    const kept = await spansRun([...WINDOW, '--otlp-file', LOG], out);
    expect(endOf(kept)).toStrictEqual({ kind: 'done', code: 1 });
    expect(kept.prompter.said.join('\n')).toContain('exists already, so nothing was written');
    expect(out.saved).toStrictEqual([]);
    const full = outOf({ save: () => err(new ToolIoError({ message: 'disk full' })) });
    const failed = await spansRun([...WINDOW, '--otlp-file', '/x/new.jsonl'], full);
    expect(endOf(failed)).toStrictEqual({ kind: 'done', code: 1 });
    expect(failed.prompter.said.join('\n')).toContain('cannot write /x/new.jsonl: disk full');
  });

  it('[RSP-04] a collector that fails is one line and exit 1 (exceptional)', async () => {
    const message = 'the collector is closed';
    const down = outOf({
      send: () => async () => Promise.resolve(err(new OtelReportError({ message }))),
    });
    const found = await spansRun([...WINDOW, '--otlp'], down);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 1 });
    expect(found.prompter.said).toHaveLength(1);
    expect(found.prompter.said[0]).toContain(message);
  });

  it('[RSP-05] a missing log sends nothing and ends with 1, and a window with no event sends no request (exceptional)', async () => {
    const out = outOf();
    const missing = await spansRun(['--otlp'], out, {});
    expect(endOf(missing)).toStrictEqual({ kind: 'done', code: 1 });
    expect(missing.prompter.said).toStrictEqual([`report: no event log at ${LOG}`]);
    const early = ['--from', '2026-12-18T07:00:00Z', '--to', '2026-12-18T08:00:00Z'];
    const empty = await spansRun([...early, '--otlp'], out);
    expect(endOf(empty)).toStrictEqual({ kind: 'done', code: 0 });
    expect(empty.prompter.said[0]).toContain('0 spans in 0 traces');
    expect(out.sent).toStrictEqual([]);
  });

  it('[RSP-06] the real save writes the text, and a folder that is missing is a failure (valid, exceptional)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'report-spans-'));
    try {
      const file = path.join(folder, 'spans.jsonl');
      expect(SPAN_OUT.save(file, '{}\n').kind).toBe('ok');
      expect(readFileSync(file, 'utf8')).toBe('{}\n');
      expect(SPAN_OUT.save(path.join(folder, 'none', 'spans.jsonl'), '').kind).toBe('failure');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
