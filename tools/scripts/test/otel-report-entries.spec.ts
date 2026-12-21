import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  harnessOf,
  harnessSources,
  logMarks,
  logUsageMarks,
  sessionEventOf,
  traceUsageMarks,
  USAGE_FILES,
  usageMarks,
  usageOfRecord,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type { LogRecord } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');

function record(service: string, attributes: LogRecord['attributes']): LogRecord {
  return { service, time: NOW, body: '', attributes };
}

describe('harness telemetry entries: unit tests generated from this BDD description: Given the four harness entries behind the event, usage and source readers, When a record, a service name or an environment goes in, Then each entry owns only its own services, an unknown service or an empty session key gives nothing, and the readers give what they gave before the split (HTE-01, HTE-02, HTE-03, HTE-04, HTE-05, HTE-06)', () => {
  it('[HTE-01] each service name maps to its old harness, and each entry owns only its own services (valid)', () => {
    expect(harnessOf(ENTRIES, 'claude-code')).toBe('claude');
    expect(harnessOf(ENTRIES, 'codex_cli_rs')).toBe('codex');
    expect(harnessOf(ENTRIES, 'codex-app-server')).toBe('codex');
    expect(harnessOf(ENTRIES, 'grok-cli')).toBe('grok');
    const owners = (service: string): readonly string[] =>
      ENTRIES.filter((entry) => entry.logs?.ownsService(service) === true).map(
        (entry) => entry.harness,
      );
    expect(owners('claude-code')).toStrictEqual(['claude']);
    expect(owners('codex_cli_rs')).toStrictEqual(['codex']);
    expect(owners('grok-cli')).toStrictEqual(['grok']);
    expect(ENTRIES.map((entry) => entry.harness)).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      'grok',
    ]);
    expect(ENTRIES.map((entry) => entry.logs?.sessionKey)).toStrictEqual([
      'session.id',
      'conversation.id',
      undefined,
      'session.id',
    ]);
  });

  it('[HTE-02] an unknown service gives no harness, no event and no usage (invalid)', () => {
    const attributes = { 'session.id': 'ses-1', 'event.name': 'api_request' };
    for (const service of ['', 'opencode', 't3code-server', 'setup-otel', 'Claude-Code']) {
      expect(harnessOf(ENTRIES, service)).toBeUndefined();
      expect(sessionEventOf(ENTRIES, record(service, attributes))).toBeUndefined();
      expect(usageOfRecord(ENTRIES, record(service, attributes))).toBeUndefined();
    }
  });

  it('[HTE-03] a record with an empty session key gives no event and no usage (exceptional)', () => {
    expect(
      sessionEventOf(ENTRIES, record('claude-code', { 'event.name': 'api_request' })),
    ).toBeUndefined();
    expect(
      usageOfRecord(
        ENTRIES,
        record('claude-code', { 'event.name': 'api_request', 'session.id': '' }),
      ),
    ).toBeUndefined();
    expect(
      sessionEventOf(ENTRIES, record('codex_cli_rs', { 'session.id': 'ses-1', 'event.name': 'x' })),
    ).toBeUndefined();
    expect(
      usageOfRecord(
        ENTRIES,
        record('codex_cli_rs', {
          'event.name': 'codex.sse_event',
          'event.kind': 'response.completed',
        }),
      ),
    ).toBeUndefined();
    expect(sessionEventOf(ENTRIES, record('grok-cli', {}))).toBeUndefined();
  });

  it('[HTE-04] the Claude, Codex and Grok readers give the events and the usage that they gave before the split (valid)', () => {
    const claude = record('claude-code', {
      'event.name': 'api_request',
      'session.id': 'ses-c',
      model: 'claude-x',
      input_tokens: 10,
      cache_creation_tokens: 5,
      cache_read_tokens: 7,
      output_tokens: 3,
      cost_usd: 0.25,
      ttft_ms: 120,
    });
    expect(sessionEventOf(ENTRIES, claude)).toStrictEqual({
      key: { harness: 'claude', sessionID: 'ses-c' },
      time: NOW,
      kind: 'model-end',
      name: '',
      id: '',
      text: '',
      model: 'claude-x',
      status: '',
      duration: 0,
      firstToken: 120,
      tokensIn: 15,
      tokensCacheWrite: 5,
      tokensCached: 7,
      tokensOut: 3,
      cost: 0.25,
    });
    expect(usageOfRecord(ENTRIES, claude)).toStrictEqual({
      harness: 'claude',
      sessionID: 'ses-c',
      time: NOW,
      model: 'claude-x',
      tokensIn: 15,
      tokensCacheWrite: 5,
      tokensCached: 7,
      tokensOut: 3,
      cost: 0.25,
    });
    const codex = record('codex_cli_rs', {
      'event.name': 'codex.sse_event',
      'event.kind': 'response.completed',
      'conversation.id': 'conv-1',
      model: 'gpt-x',
      input_token_count: 100,
      cached_token_count: 40,
      output_token_count: 9,
    });
    expect(usageOfRecord(ENTRIES, codex)).toStrictEqual({
      harness: 'codex',
      sessionID: 'conv-1',
      time: NOW,
      model: 'gpt-x',
      tokensIn: 60,
      tokensCached: 40,
      tokensOut: 9,
      cost: 0,
    });
    expect(sessionEventOf(ENTRIES, codex)).toMatchObject({
      key: { harness: 'codex', sessionID: 'conv-1' },
      kind: 'model-end',
      tokensIn: 60,
      tokensCached: 40,
      tokensOut: 9,
    });
    const grok = record('grok-cli', { 'session.id': 'ses-g', tool_name: 'read', duration_ms: 12 });
    expect(sessionEventOf(ENTRIES, grok)).toMatchObject({
      key: { harness: 'grok', sessionID: 'ses-g' },
      kind: 'other',
      name: 'read',
      duration: 12,
    });
    expect(usageOfRecord(ENTRIES, grok)).toBeUndefined();
  });

  it('[HTE-05] the prefilter marks are the ones the three old lists held, in the old order (valid)', () => {
    expect(logUsageMarks(ENTRIES)).toStrictEqual(['api_request', 'codex.sse_event']);
    expect(traceUsageMarks(ENTRIES)).toStrictEqual(['gen_ai.usage', 'opencode.usage']);
    expect(usageMarks(ENTRIES)).toStrictEqual([
      'api_request',
      'codex.sse_event',
      'gen_ai.usage',
      'opencode.usage',
    ]);
    expect(logMarks(ENTRIES)).toStrictEqual(['user_prompt', 'api_request', 'codex.sse_event']);
  });

  it('[HTE-06] the usage sources come from OpenCode and Grok only, from the home or from the named stores, and an absent store gives no event (valid, invalid)', async () => {
    expect(harnessSources(ENTRIES, {})).toHaveLength(0);
    expect(harnessSources(ENTRIES, { HOME: '/nonexistent-home' })).toHaveLength(2);
    expect(
      harnessSources(ENTRIES, {
        OPENCODE_DATABASE: '/nonexistent/a.db',
        GROK_SESSIONS: '/nonexistent/s',
      }),
    ).toHaveLength(2);
    expect(harnessSources(ENTRIES, { GROK_SESSIONS: '/nonexistent/s' })).toHaveLength(1);
    expect(harnessSources(ENTRIES, { OPENCODE_DATABASE: '/nonexistent/a.db' })).toHaveLength(1);
    expect(
      ENTRIES.map((entry) => entry.sources({ HOME: '/nonexistent-home' }, USAGE_FILES).length),
    ).toStrictEqual([0, 0, 1, 1]);
    for (const source of harnessSources(ENTRIES, { HOME: '/nonexistent-home' })) {
      const result = await run(source(0));
      expect(result).toStrictEqual({ kind: 'ok', value: [] });
    }
  });
});
