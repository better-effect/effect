import type { HarnessID } from '@better-effect/zf-model';
import type { SessionEvent } from './events.ts';
import type { Attributes, LogRecord } from './otlp.ts';

export const EVENT_NAME = 'event.name';

export function text(attributes: Attributes, key: string): string {
  const value = attributes[key];
  return value === undefined ? '' : String(value);
}

export function amount(attributes: Attributes, key: string): number {
  const value = Number(attributes[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function baseEvent(harness: HarnessID, sessionID: string, time: number): SessionEvent {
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
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
  };
}

export function blank(harness: HarnessID, sessionID: string, record: LogRecord): SessionEvent {
  return {
    ...baseEvent(harness, sessionID, record.time),
    name: text(record.attributes, 'tool_name'),
    model: text(record.attributes, 'model'),
    duration: amount(record.attributes, 'duration_ms'),
  };
}
