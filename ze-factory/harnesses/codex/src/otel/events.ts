import { amount, blank, EVENT_NAME, text } from '@better-effect/zf-harness-contract/otel';
import type {
  Attributes,
  EventKind,
  LogRecord,
  SessionEvent,
} from '@better-effect/zf-harness-contract/otel';

export const CODEX_SERVICES: readonly string[] = Object.freeze([
  'codex_cli_rs',
  'codex-app-server',
]);

const CODEX_SERVICE: Readonly<RegExp> = Object.freeze(/^codex(?:[_-][a-z0-9]+)*$/u);

export function isCodexService(service: string): boolean {
  return CODEX_SERVICE.test(service);
}

const HTTP_ERROR_FROM = 400;

const CODEX_KINDS: Readonly<Record<string, EventKind>> = Object.freeze({
  'codex.user_prompt': 'prompt',
  'codex.tool_decision': 'tool-start',
  'codex.tool_result': 'tool-end',
  'codex.turn_ttft': 'first-token',
});

function codexModelEvent(base: SessionEvent, attributes: Attributes): SessionEvent {
  const name = text(attributes, EVENT_NAME);
  if (name === 'codex.sse_event' && text(attributes, 'event.kind') === 'response.completed') {
    const cached = amount(attributes, 'cached_token_count');
    return {
      ...base,
      kind: 'model-end',
      duration: 0,
      tokensIn: Math.max(0, amount(attributes, 'input_token_count') - cached),
      tokensCached: cached,
      tokensOut: amount(attributes, 'output_token_count'),
    };
  }
  const status = amount(attributes, 'http.response.status_code');
  if (name === 'codex.api_request' && status >= HTTP_ERROR_FROM) {
    return { ...base, kind: 'model-error', status: String(status) };
  }
  return base;
}

export function codexEvent(record: LogRecord, sessionID: string): SessionEvent {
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
