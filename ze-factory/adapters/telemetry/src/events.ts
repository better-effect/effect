import { text } from './event-kit.ts';
import { HARNESS_TELEMETRY } from './harnesses/index.ts';
import type { LogReader } from './harness-telemetry.ts';
import type { Harness, SessionEvent } from './model.ts';
import type { LogRecord } from './otlp.ts';

interface LogOwner {
  readonly harness: Harness;
  readonly logs: LogReader;
}

export function logOwnerOf(service: string): LogOwner | undefined {
  for (const entry of HARNESS_TELEMETRY) {
    if (entry.logs?.ownsService(service) === true)
      return { harness: entry.harness, logs: entry.logs };
  }
  return undefined;
}

export function harnessOf(service: string): Harness | undefined {
  return logOwnerOf(service)?.harness;
}

export function sessionEventOf(record: LogRecord): SessionEvent | undefined {
  const owner = logOwnerOf(record.service);
  if (owner === undefined) return undefined;
  const sessionID = text(record.attributes, owner.logs.sessionKey);
  if (sessionID === '') return undefined;
  return owner.logs.event(record, sessionID);
}
