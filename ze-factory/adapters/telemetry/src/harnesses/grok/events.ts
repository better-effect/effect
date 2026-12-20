import { blank } from '../../event-kit.ts';
import type { SessionEvent } from '../../model.ts';
import type { LogRecord } from '../../otlp.ts';

export const GROK_SERVICE = 'grok-cli';

export function grokLogEvent(record: LogRecord, sessionID: string): SessionEvent {
  return blank('grok', sessionID, record);
}
