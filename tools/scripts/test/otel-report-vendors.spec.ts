import { op, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  parseOptions,
  report,
  textOf,
  vendorOf,
  vendorOfModel,
  vendorRows,
  vendorTable,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type { Report, SessionTelemetry } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { RECORDED, recordedLines, recordedText } from './support/otel-recorded.ts';
import { grokEvents } from '../../../ze-factory/harnesses/grok/src/otel/session-events.ts';
import { opencodeEvents } from '../../../ze-factory/harnesses/opencode/src/otel/events.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const LAYOUT_ARGS: readonly string[] = [
  '--process-folder',
  'ai-sdlc',
  '--process-entry',
  'AGENTS.md',
];

function session(
  harness: string,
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
      tokensCached: 0,
      tokensOut: 0,
      cost: 0,
      unpriced: [],
      ...counts,
    },
    slow: { model: 0, tools: 0, firstToken: 0, slowestTools: [] },
    reads: [],
  };
}

describe('[otel-report-vendors] one line per vendor', () => {
  it('[VND-01] names the vendor from the model id, or from the harness when the model is unknown', () => {
    expect(vendorOf(ENTRIES, session('claude', 'claude-opus-5-5'))).toBe('anthropic');
    expect(vendorOf(ENTRIES, session('codex', 'gpt-6-luna'))).toBe('openai');
    expect(vendorOf(ENTRIES, session('codex', 'codex-auto-review'))).toBe('openai');
    expect(vendorOf(ENTRIES, session('grok', 'grok-4.7'))).toBe('xai');
    expect(vendorOf(ENTRIES, session('opencode', 'glm-5.3-flash'))).toBe('zhipu');
    expect(vendorOf(ENTRIES, session('opencode', 'gemini-3-pro'))).toBe('google');
    expect(vendorOf(ENTRIES, session('claude', undefined))).toBe('anthropic');
    expect(vendorOf(ENTRIES, session('opencode', undefined))).toBe('opencode');
    expect(vendorOf(ENTRIES, session('opencode', 'qwen-9'))).toBe('opencode');
  });

  it('[VND-02] sums the sessions, errors, model calls, tokens and cost of each vendor', () => {
    const rows = vendorRows(ENTRIES, [
      session('claude', 'claude-opus-5-5', {
        modelCalls: 3,
        apiErrors: 1,
        tokensIn: 10,
        tokensCached: 30,
        tokensOut: 5,
        cost: 1.5,
      }),
      session('claude', 'claude-haiku-5-5', {
        modelCalls: 2,
        tokensIn: 4,
        tokensCached: 6,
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
        tokensCached: 36,
        tokensOut: 7,
        cost: 1.75,
      },
      {
        vendor: 'openai',
        sessions: 1,
        errors: 0,
        modelCalls: 7,
        tokensIn: 100,
        tokensCached: 0,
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
        tokensCached: 36,
        tokensOut: 7,
        cost: 1.75,
      },
      {
        vendor: 'openai',
        sessions: 1,
        errors: 0,
        modelCalls: 7,
        tokensIn: 100,
        tokensCached: 0,
        tokensOut: 9,
        cost: 0,
      },
    ]).split('\n');
    expect(table[0]).toMatch(/^vendor +sessions +errors +model +tokens in\/cached\/out +cost$/u);
    expect(table[1]).toMatch(/^anthropic +2 +1 +5 +14\/36\/7 +1\.75$/u);
    expect(table[2]).toMatch(/^openai +1 +0 +7 +100\/0\/9 +-$/u);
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
    expect(textOf(ENTRIES, result, options).split('\n')[1]).toMatch(/^xai +1 +0 +1 +0\/0\/0 +-$/u);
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
      report(ENTRIES, options, NOW, [
        () => op('grok')(async () => Promise.resolve(grok)),
        () => op('opencode')(async () => Promise.resolve(opencode)),
      ]),
    );
    expect(result.kind).toBe('ok');
    const inner =
      result.kind === 'ok' && result.value.kind === 'ok' ? result.value.value : undefined;
    expect(vendorRows(ENTRIES, inner?.sessions ?? [])).toStrictEqual([
      {
        vendor: 'anthropic',
        sessions: 1,
        errors: 1,
        modelCalls: 0,
        tokensIn: 0,
        tokensCached: 0,
        tokensOut: 0,
        cost: 0,
      },
      {
        vendor: 'openai',
        sessions: 3,
        errors: 0,
        modelCalls: 2,
        tokensIn: 4167,
        tokensCached: 258_160,
        tokensOut: 1294,
        cost: 0,
      },
      {
        vendor: 'opencode',
        sessions: 6,
        errors: 0,
        modelCalls: 0,
        tokensIn: 0,
        tokensCached: 0,
        tokensOut: 0,
        cost: 0,
      },
      {
        vendor: 'xai',
        sessions: 2,
        errors: 0,
        modelCalls: 1,
        tokensIn: 14_650,
        tokensCached: 10_112,
        tokensOut: 61,
        cost: 0,
      },
    ]);
  });

  it('[VND-06] names the vendor of a model from the model prefixes of the entries, gives none for an unknown or blank model, and none without entries', () => {
    expect(
      ['claude-opus-5-5', 'gpt-6', 'codex-x', 'o3', 'grok-4', 'glm-5', 'gemini-3'].map((model) =>
        vendorOfModel(ENTRIES, model),
      ),
    ).toStrictEqual(['anthropic', 'openai', 'openai', 'openai', 'xai', 'zhipu', 'google']);
    expect([vendorOfModel(ENTRIES, 'qwen-9'), vendorOfModel(ENTRIES, '')]).toStrictEqual([
      undefined,
      undefined,
    ]);
    expect(vendorOfModel([], 'claude-opus-5-5')).toBeUndefined();
  });

  it('[VND-07] sums the cached tokens of each vendor and keeps them out of the fresh input (valid, exceptional)', () => {
    const rows = vendorRows(ENTRIES, [
      session('codex', 'gpt-6-luna', { tokensIn: 5, tokensCached: 95, tokensOut: 1 }),
      session('codex', 'gpt-6-luna', { tokensIn: 0, tokensCached: 0, tokensOut: 0 }),
    ]);
    expect(rows).toStrictEqual([
      {
        vendor: 'openai',
        sessions: 2,
        errors: 0,
        modelCalls: 0,
        tokensIn: 5,
        tokensCached: 95,
        tokensOut: 1,
        cost: 0,
      },
    ]);
    expect(vendorRows(ENTRIES, [])).toStrictEqual([]);
  });
});
