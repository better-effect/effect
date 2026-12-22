import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { baseEvent } from '@better-effect/zf-harness-contract/otel';
import type { SessionEvent } from '@better-effect/zf-harness-contract/otel';

export const MICROS_IN_MILLI = 1000;
export const MILLIS_IN_SECOND = 1000;
export const TOOL_META = 'x.ai/tool';
export const ENDED_STATUSES: readonly string[] = Object.freeze(['completed', 'failed']);
export const READ_KIND = 'read';
export const READ_NAME = 'read';

function record(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function timeOfUpdate(line: UnknownRecord): number {
  const micros = amount(line['timestamp_us']);
  if (micros > 0) return Math.floor(micros / MICROS_IN_MILLI);
  return Math.floor(amount(line['timestamp']) * MILLIS_IN_SECOND);
}

function toolName(update: UnknownRecord): string {
  const tool = record(record(update['_meta'])[TOOL_META]);
  return text(tool['kind']) === READ_KIND ? READ_NAME : text(tool['name']);
}

function inputText(update: UnknownRecord): string {
  const input = update['rawInput'];
  return isRecord(input) ? JSON.stringify(input) : '';
}

function requestsOf(usage: UnknownRecord): { readonly requests?: number } {
  const calls = amount(usage['modelCalls']);
  return calls > 0 ? { requests: calls } : {};
}

function turnEnd(base: SessionEvent, usage: UnknownRecord): readonly SessionEvent[] {
  const cached = amount(usage['cachedReadTokens']);
  return [
    {
      ...base,
      kind: 'model-end',
      duration: amount(usage['apiDurationMs']),
      tokensIn: Math.max(0, amount(usage['inputTokens']) - cached),
      tokensCached: cached,
      tokensOut: amount(usage['outputTokens']),
      ...requestsOf(usage),
    },
    { ...base, kind: 'response' },
  ];
}

function toolEvents(
  base: SessionEvent,
  kind: string,
  update: UnknownRecord,
): readonly SessionEvent[] {
  const id = text(update['toolCallId']);
  if (kind === 'tool_call') {
    return [{ ...base, kind: 'tool-start', id, name: toolName(update), text: inputText(update) }];
  }
  const status = text(update['status']);
  if (!ENDED_STATUSES.includes(status)) return [base];
  return [{ ...base, kind: 'tool-end', id, status: status === 'completed' ? 'true' : 'false' }];
}

function updateEvents(line: UnknownRecord, fallback: string): readonly SessionEvent[] {
  const params = record(line['params']);
  const update = record(params['update']);
  const named = text(params['sessionId']);
  const session = named === '' ? fallback : named;
  const time = timeOfUpdate(line);
  if (session === '' || time === 0) return [];
  const base = baseEvent('grok', session, time);
  const kind = text(update['sessionUpdate']);
  if (isRecord(update['usage'])) return turnEnd(base, update['usage']);
  if (kind === 'user_message_chunk') {
    const model = text(record(update['_meta'])['modelId']);
    return [{ ...base, kind: 'prompt', model, text: text(record(update['content'])['text']) }];
  }
  if (kind === 'tool_call' || kind === 'tool_call_update') return toolEvents(base, kind, update);
  return [base];
}

function endOf(start: SessionEvent, end: SessionEvent): SessionEvent {
  return {
    ...end,
    name: start.name,
    text: start.text,
    duration: Math.max(0, end.time - start.time),
  };
}

function closedAt(turn: SessionEvent, open: ReadonlyMap<string, SessionEvent>): SessionEvent[] {
  return [...open.values()].map((start) =>
    endOf(start, { ...turn, kind: 'tool-end', id: start.id, status: 'false', duration: 0 }),
  );
}

function withDurations(events: readonly SessionEvent[]): readonly SessionEvent[] {
  const open = new Map<string, SessionEvent>();
  return events.flatMap((event) => {
    if (event.kind === 'tool-start') open.set(event.id, event);
    if (event.kind === 'model-end') {
      const closed = closedAt(event, open);
      open.clear();
      return [...closed, event];
    }
    if (event.kind !== 'tool-end') return [event];
    const start = open.get(event.id);
    open.delete(event.id);
    return [start === undefined ? event : endOf(start, event)];
  });
}

function firstPromptOnly(events: readonly SessionEvent[]): readonly SessionEvent[] {
  let seen = false;
  return events.map((event) => {
    if (event.kind !== 'prompt') return event;
    const kept: SessionEvent = seen ? { ...event, kind: 'other', text: '' } : event;
    seen = true;
    return kept;
  });
}

export function grokEvents(lines: readonly unknown[], fallback: string): readonly SessionEvent[] {
  const events = lines.flatMap((line) => (isRecord(line) ? updateEvents(line, fallback) : []));
  return firstPromptOnly(withDurations(events));
}
