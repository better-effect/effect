import { op, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  grokEvents,
  opencodeEvents,
  parseOptions,
  report,
  textOf,
  vendorOf,
  vendorRows,
  vendorTable,
} from '../src/index.ts';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { Report, SessionTelemetry } from '../src/index.ts';
import { RECORDED, recordedLines, recordedText } from './recorded.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const LAYOUT_ARGS: readonly string[] = [
  '--process-folder',
  'ai-sdlc',
  '--process-entry',
  'AGENTS.md',
];

function session(
  harness: HarnessID,
  model: string | undefined,
  counts: Partial<SessionTelemetry['counts']> = {},
): SessionTelemetry {
  return {
    key: { harness, sessionID: `${harness}-${model ?? 'none'}` },
    slot: undefined,
    brief: undefined,
    model,
    firstEventAt: NOW,
    lastEventAt: NOW,
    state: { kind: 'idle', since: NOW },
    verdict: { kind: 'ok' },
    counts: {
      modelCalls: 0,
      toolCalls: 0,
      apiErrors: 0,
      tokensIn: 0,
      tokensOut: 0,
      cost: 0,
      ...counts,
    },
    slow: { model: 0, tools: 0, firstToken: 0, slowestTools: [] },
    reads: [],
  };
}

describe('[otel-report-vendors] one line per vendor', () => {
  it('[VND-01] names the vendor from the model id, or from the harness when the model is unknown', () => {
    expect(vendorOf(session('claude', 'claude-opus-5-5'))).toBe('anthropic');
    expect(vendorOf(session('codex', 'gpt-6-luna'))).toBe('openai');
    expect(vendorOf(session('codex', 'codex-auto-review'))).toBe('openai');
    expect(vendorOf(session('grok', 'grok-4.7'))).toBe('xai');
    expect(vendorOf(session('opencode', 'glm-5.3-flash'))).toBe('zhipu');
    expect(vendorOf(session('opencode', 'gemini-3-pro'))).toBe('google');
    expect(vendorOf(session('claude', undefined))).toBe('anthropic');
    expect(vendorOf(session('opencode', undefined))).toBe('opencode');
    expect(vendorOf(session('opencode', 'qwen-9'))).toBe('opencode');
  });

  it('[VND-02] sums the sessions, errors, model calls, tokens and cost of each vendor', () => {
    const rows = vendorRows([
      session('claude', 'claude-opus-5-5', {
        modelCalls: 3,
        apiErrors: 1,
        tokensIn: 10,
        tokensOut: 5,
        cost: 1.5,
      }),
      session('claude', 'claude-haiku-5-5', {
        modelCalls: 2,
        tokensIn: 4,
        tokensOut: 2,
        cost: 0.25,
      }),
      session('codex', 'gpt-6-luna', { modelCalls: 7, tokensIn: 100, tokensOut: 9 }),
    ]);
    expect(rows).toStrictEqual([
      {
        vendor: 'anthropic',
        sessions: 2,
        errors: 1,
        modelCalls: 5,
        tokensIn: 14,
        tokensOut: 7,
        cost: 1.75,
      },
      {
        vendor: 'openai',
        sessions: 1,
        errors: 0,
        modelCalls: 7,
        tokensIn: 100,
        tokensOut: 9,
        cost: 0,
      },
    ]);
  });

  it('[VND-03] prints the rows as a table, with - for a vendor that sends no cost', () => {
    const table = vendorTable([
      {
        vendor: 'anthropic',
        sessions: 2,
        errors: 1,
        modelCalls: 5,
        tokensIn: 14,
        tokensOut: 7,
        cost: 1.75,
      },
      {
        vendor: 'openai',
        sessions: 1,
        errors: 0,
        modelCalls: 7,
        tokensIn: 100,
        tokensOut: 9,
        cost: 0,
      },
    ]).split('\n');
    expect(table[0]).toMatch(/^vendor +sessions +errors +model +tokens in\/out +cost$/u);
    expect(table[1]).toMatch(/^anthropic +2 +1 +5 +14\/7 +1\.75$/u);
    expect(table[2]).toMatch(/^openai +1 +0 +7 +100\/9 +-$/u);
  });

  it('[VND-04] --vendors prints the vendor table in place of the session table', () => {
    const options = parseOptions([...LAYOUT_ARGS, '--vendors'], {});
    expect(options?.vendors).toBe(true);
    if (options === undefined) return;
    const result: Report = {
      now: NOW,
      window: 1,
      files: [],
      sessions: [session('grok', 'grok-4.7', { modelCalls: 1 })],
    };
    expect(textOf(result, options).split('\n')[1]).toMatch(/^xai +1 +0 +1 +0\/0 +-$/u);
    expect(parseOptions([...LAYOUT_ARGS], {})?.vendors).toBe(false);
  });

  it('[VND-05] sums the vendors of the recorded sessions of Claude Code, Codex, OpenCode and Grok', async () => {
    const grok = grokEvents(recordedLines('grok-updates.jsonl'), '');
    const rows: unknown = JSON.parse(recordedText('opencode-rows.json'));
    const opencode = isRecord(rows) ? opencodeEvents(rows['messages'], rows['parts']) : [];
    const options = {
      layout: { folder: 'ai-sdlc', entry: 'AGENTS.md' },
      directory: RECORDED,
      window: 240 * 60_000,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: true,
      json: false,
    };
    const result = await run(
      report(options, NOW, [
        () => op('grok')(async () => Promise.resolve(grok)),
        () => op('opencode')(async () => Promise.resolve(opencode)),
      ]),
    );
    expect(result.kind).toBe('ok');
    const inner =
      result.kind === 'ok' && result.value.kind === 'ok' ? result.value.value : undefined;
    expect(vendorRows(inner?.sessions ?? [])).toStrictEqual([
      {
        vendor: 'anthropic',
        sessions: 1,
        errors: 1,
        modelCalls: 0,
        tokensIn: 0,
        tokensOut: 0,
        cost: 0,
      },
      {
        vendor: 'openai',
        sessions: 3,
        errors: 0,
        modelCalls: 2,
        tokensIn: 262_327,
        tokensOut: 1294,
        cost: 0,
      },
      {
        vendor: 'opencode',
        sessions: 6,
        errors: 0,
        modelCalls: 0,
        tokensIn: 0,
        tokensOut: 0,
        cost: 0,
      },
      {
        vendor: 'xai',
        sessions: 2,
        errors: 0,
        modelCalls: 1,
        tokensIn: 24_762,
        tokensOut: 61,
        cost: 0,
      },
    ]);
  });
});
