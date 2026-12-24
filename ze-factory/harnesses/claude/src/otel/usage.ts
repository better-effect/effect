import { EVENT_NAME, text } from '@better-effect/zf-harness-contract/otel';
import type { LogRecord, UsageEvent } from '@better-effect/zf-harness-contract/otel';
import { requestCounts } from './request-counts.ts';

export const CLAUDE_REQUEST = 'api_request';

export function claudeUsage(record: LogRecord): UsageEvent | undefined {
  const { attributes } = record;
  if (text(attributes, EVENT_NAME) !== CLAUDE_REQUEST) return undefined;
  const sessionID = text(attributes, 'session.id');
  if (sessionID === '') return undefined;
  return {
    harness: 'claude',
    sessionID,
    time: record.time,
    model: text(attributes, 'model'),
    ...requestCounts(attributes),
  };
}
