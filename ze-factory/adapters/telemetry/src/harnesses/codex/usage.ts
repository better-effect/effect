import { amount, EVENT_NAME, text } from '@better-effect/zf-harness-contract/otel';
import type { LogRecord, UsageEvent } from '@better-effect/zf-harness-contract/otel';

export const CODEX_COMPLETED = 'codex.sse_event';

const CODEX_COMPLETED_KIND = 'response.completed';

export function codexUsage(record: LogRecord): UsageEvent | undefined {
  const { attributes } = record;
  const completed = text(attributes, 'event.kind') === CODEX_COMPLETED_KIND;
  if (text(attributes, EVENT_NAME) !== CODEX_COMPLETED || !completed) return undefined;
  const sessionID = text(attributes, 'conversation.id');
  if (sessionID === '') return undefined;
  const cached = amount(attributes, 'cached_token_count');
  return {
    harness: 'codex',
    sessionID,
    time: record.time,
    model: text(attributes, 'model'),
    tokensIn: Math.max(0, amount(attributes, 'input_token_count') - cached),
    tokensCached: cached,
    tokensOut: amount(attributes, 'output_token_count'),
    cost: 0,
  };
}
