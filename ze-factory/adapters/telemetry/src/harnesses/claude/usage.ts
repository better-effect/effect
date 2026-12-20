import { amount, EVENT_NAME, text } from '../../event-kit.ts';
import type { UsageEvent } from '../../model.ts';
import type { LogRecord } from '../../otlp.ts';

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
    tokensIn: amount(attributes, 'input_tokens') + amount(attributes, 'cache_creation_tokens'),
    tokensCached: amount(attributes, 'cache_read_tokens'),
    tokensOut: amount(attributes, 'output_tokens'),
    cost: amount(attributes, 'cost_usd'),
  };
}
