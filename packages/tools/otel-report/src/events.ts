import type { Attributes, LogRecord } from './otlp.ts';
import type { EventKind, Harness, SessionEvent } from './model.ts';

export const CLAUDE_SERVICE = 'claude-code';
export const CODEX_SERVICE_PREFIX = 'codex';
export const GROK_SERVICE = 'grok-cli';
export const HTTP_ERROR_FROM = 400;

const EVENT_NAME = 'event.name';

const CLAUDE_KINDS: Readonly<Record<string, EventKind>> = Object.freeze({
  user_prompt: 'prompt',
  api_request: 'model-end',
  api_error: 'model-error',
  tool_decision: 'tool-start',
  tool_result: 'tool-end',
  assistant_response: 'response',
});

const CODEX_KINDS: Readonly<Record<string, EventKind>> = Object.freeze({
  'codex.user_prompt': 'prompt',
  'codex.tool_decision': 'tool-start',
  'codex.tool_result': 'tool-end',
  'codex.turn_ttft': 'first-token',
});

export function text(attributes: Attributes, key: string): string {
  const value = attributes[key];
  return value === undefined ? '' : String(value);
}

export function amount(attributes: Attributes, key: string): number {
  const value = Number(attributes[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function harnessOf(service: string): Harness | undefined {
  if (service === CLAUDE_SERVICE) return 'claude';
  if (service.startsWith(CODEX_SERVICE_PREFIX)) return 'codex';
  if (service === GROK_SERVICE) return 'grok';
  return undefined;
}

export function baseEvent(harness: Harness, sessionID: string, time: number): SessionEvent {
  return {
    key: { harness, sessionID },
    time,
    kind: 'other',
    name: '',
    id: '',
    text: '',
    model: '',
    status: '',
    duration: 0,
    firstToken: 0,
    tokensIn: 0,
    tokensOut: 0,
    cost: 0,
  };
}

function blank(harness: Harness, sessionID: string, record: LogRecord): SessionEvent {
  return {
    ...baseEvent(harness, sessionID, record.time),
    name: text(record.attributes, 'tool_name'),
    model: text(record.attributes, 'model'),
    duration: amount(record.attributes, 'duration_ms'),
  };
}

function claudeEvent(record: LogRecord, sessionID: string): SessionEvent {
  const attributes = record.attributes;
  const kind = CLAUDE_KINDS[text(attributes, EVENT_NAME)] ?? 'other';
  const base = blank('claude', sessionID, record);
  if (kind === 'prompt') return { ...base, kind, text: text(attributes, 'prompt') };
  if (kind === 'model-end') {
    return {
      ...base,
      kind,
      firstToken: amount(attributes, 'ttft_ms'),
      tokensIn: amount(attributes, 'input_tokens'),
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

function codexModelEvent(base: SessionEvent, attributes: Attributes): SessionEvent {
  const name = text(attributes, EVENT_NAME);
  if (name === 'codex.sse_event' && text(attributes, 'event.kind') === 'response.completed') {
    return {
      ...base,
      kind: 'model-end',
      duration: 0,
      tokensIn: amount(attributes, 'input_token_count'),
      tokensOut: amount(attributes, 'output_token_count'),
    };
  }
  const status = amount(attributes, 'http.response.status_code');
  if (name === 'codex.api_request' && status >= HTTP_ERROR_FROM) {
    return { ...base, kind: 'model-error', status: String(status) };
  }
  return base;
}

function codexEvent(record: LogRecord, sessionID: string): SessionEvent {
  const attributes = record.attributes;
  const kind = CODEX_KINDS[text(attributes, EVENT_NAME)] ?? 'other';
  const base = blank('codex', sessionID, record);
  if (kind === 'prompt') return { ...base, kind, text: text(attributes, 'prompt') };
  if (kind === 'tool-start') return { ...base, kind, id: text(attributes, 'call_id') };
  if (kind === 'tool-end') {
    return {
      ...base,
      kind,
      id: text(attributes, 'call_id'),
      text: text(attributes, 'arguments'),
      status: text(attributes, 'success'),
    };
  }
  if (kind === 'first-token') return { ...base, kind, firstToken: base.duration, duration: 0 };
  return codexModelEvent(base, attributes);
}

export function sessionEventOf(record: LogRecord): SessionEvent | undefined {
  const harness = harnessOf(record.service);
  if (harness === undefined) return undefined;
  const sessionID = text(record.attributes, harness === 'codex' ? 'conversation.id' : 'session.id');
  if (sessionID === '') return undefined;
  if (harness === 'claude') return claudeEvent(record, sessionID);
  if (harness === 'codex') return codexEvent(record, sessionID);
  return blank(harness, sessionID, record);
}
