import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { usageOfLine, usageOfRecord } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type { LogRecord } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';

const NOW = Date.parse('2026-12-16T09:35:00Z');
const TRACES = path.resolve(
  import.meta.dirname,
  '../../../ze-factory/apps/worker-report/test/fixtures/cost/traces.jsonl',
);

function record(service: string, attributes: LogRecord['attributes']): LogRecord {
  return { service, time: NOW, body: '', attributes };
}

function traceLines(): readonly unknown[] {
  return readFileSync(TRACES, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line));
}

describe('[otel-report-usage] the tokens and the cost that each model call reports', () => {
  it('[WRC-08] reads the tokens and the cost of OpenCode from its spans, with the cached input apart', () => {
    const [first, second] = traceLines();
    expect(usageOfLine(ENTRIES, first)).toStrictEqual([
      {
        harness: 'opencode',
        sessionID: 'ses_o1',
        time: NOW,
        model: 'claude-sonnet-5-5',
        tokensIn: 500,
        tokensCached: 1500,
        tokensOut: 300,
        cost: 0.12,
      },
    ]);
    expect(usageOfLine(ENTRIES, second)).toHaveLength(1);
    expect(usageOfLine(ENTRIES, second)[0]).toMatchObject({
      sessionID: 'ses_o2',
      cost: 0.05,
      tokensIn: 1000,
    });
  });

  it('[WRC-08] reads no usage from a span of another service or a span with no usage', () => {
    expect(
      usageOfLine(ENTRIES, {
        resourceSpans: [
          {
            resource: {
              attributes: [{ key: 'service.name', value: { stringValue: 't3code-server' } }],
            },
            scopeSpans: [
              {
                spans: [
                  {
                    name: 'LLM.stream',
                    endTimeUnixNano: '1797414900000000000',
                    attributes: [
                      { key: 'session.id', value: { stringValue: 's' } },
                      { key: 'gen_ai.usage.input_tokens', value: { intValue: '5' } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    ).toStrictEqual([]);
    expect(usageOfLine(ENTRIES, 'not a trace line')).toStrictEqual([]);
  });

  it('[WRC-09] reads a Claude model call with its cost, its cached input and its cache writes', () => {
    expect(
      usageOfRecord(
        ENTRIES,
        record('claude-code', {
          'event.name': 'api_request',
          'session.id': 'c-1',
          model: 'claude-opus-5-5',
          cost_usd: '1.5',
          input_tokens: '1000',
          cache_read_tokens: '50000',
          cache_creation_tokens: '700',
          output_tokens: '200',
        }),
      ),
    ).toStrictEqual({
      harness: 'claude',
      sessionID: 'c-1',
      time: NOW,
      model: 'claude-opus-5-5',
      tokensIn: 1700,
      tokensCacheWrite: 700,
      tokensCached: 50000,
      tokensOut: 200,
      cost: 1.5,
    });
  });

  it('[WRC-09] reads a Codex model call with its input net of the cached input and with no cost', () => {
    expect(
      usageOfRecord(
        ENTRIES,
        record('codex-app-server', {
          'event.name': 'codex.sse_event',
          'event.kind': 'response.completed',
          'conversation.id': 'x-1',
          model: 'gpt-6-luna',
          input_token_count: '119269',
          cached_token_count: 115511,
          cache_write_token_count: 0,
          output_token_count: '1253',
        }),
      ),
    ).toStrictEqual({
      harness: 'codex',
      sessionID: 'x-1',
      time: NOW,
      model: 'gpt-6-luna',
      tokensIn: 3758,
      tokensCached: 115511,
      tokensOut: 1253,
      cost: 0,
    });
  });

  it('[WRC-09] reads no usage from an event that is no finished model call, or has no session', () => {
    expect(
      usageOfRecord(
        ENTRIES,
        record('claude-code', { 'event.name': 'user_prompt', 'session.id': 'c-1' }),
      ),
    ).toBeUndefined();
    expect(
      usageOfRecord(
        ENTRIES,
        record('codex-app-server', {
          'event.name': 'codex.sse_event',
          'event.kind': 'response.output_text.delta',
          'conversation.id': 'x-1',
        }),
      ),
    ).toBeUndefined();
    expect(
      usageOfRecord(
        ENTRIES,
        record('claude-code', { 'event.name': 'api_request', input_tokens: '5' }),
      ),
    ).toBeUndefined();
  });
});
