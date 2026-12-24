import { blank } from '@better-effect/zf-harness-contract/otel';
import type { LogRecord, SessionEvent } from '@better-effect/zf-harness-contract/otel';

export const GROK_SERVICE = 'grok-cli';

export function grokLogEvent(record: LogRecord, sessionID: string): SessionEvent {
  return blank('grok', sessionID, record);
}
