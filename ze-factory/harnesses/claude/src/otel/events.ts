import { amount, blank, EVENT_NAME, text } from '@better-effect/zf-harness-contract/otel';
import type { EventKind, LogRecord, SessionEvent } from '@better-effect/zf-harness-contract/otel';

export const CLAUDE_SERVICE = 'claude-code';

const CLAUDE_KINDS: Readonly<Record<string, EventKind>> = Object.freeze({
  user_prompt: 'prompt',
  api_request: 'model-end',
  api_error: 'model-error',
  tool_decision: 'tool-start',
  tool_result: 'tool-end',
  assistant_response: 'response',
});

export function claudeEvent(record: LogRecord, sessionID: string): SessionEvent {
  const attributes = record.attributes;
  const kind = CLAUDE_KINDS[text(attributes, EVENT_NAME)] ?? 'other';
  const base = blank('claude', sessionID, record);
  if (kind === 'prompt') return { ...base, kind, text: text(attributes, 'prompt') };
  if (kind === 'model-end') {
    return {
      ...base,
      kind,
      firstToken: amount(attributes, 'ttft_ms'),
      tokensIn: amount(attributes, 'input_tokens') + amount(attributes, 'cache_creation_tokens'),
      tokensCacheWrite: amount(attributes, 'cache_creation_tokens'),
      tokensCached: amount(attributes, 'cache_read_tokens'),
      tokensOut: amount(attributes, 'output_tokens'),
      cost: amount(attributes, 'cost_usd'),
    };
  }
  if (kind === 'model-error') return { ...base, kind, status: text(attributes, 'status_code') };
  if (kind === 'tool-start') {
    const accepted = text(attributes, 'decision') === 'accept';
    return {
      ...base,
      kind: accepted ? kind : 'other',
      id: text(attributes, 'tool_use_id'),
      text: text(attributes, 'tool_parameters'),
    };
  }
  if (kind === 'tool-end') {
    const input = text(attributes, 'tool_input');
    return {
      ...base,
      kind,
      id: text(attributes, 'tool_use_id'),
      text: input === '' ? text(attributes, 'tool_parameters') : input,
      status: text(attributes, 'success'),
    };
  }
  return { ...base, kind };
}
