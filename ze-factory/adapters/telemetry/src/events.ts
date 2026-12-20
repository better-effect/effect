import { text } from '@better-effect/zf-harness-contract/otel';
import type { LogReader, LogRecord, SessionEvent } from '@better-effect/zf-harness-contract/otel';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import { HARNESS_TELEMETRY } from './harnesses/index.ts';

interface LogOwner {
  readonly harness: HarnessID;
  readonly logs: LogReader;
}

export function logOwnerOf(service: string): LogOwner | undefined {
  for (const entry of HARNESS_TELEMETRY) {
    if (entry.logs?.ownsService(service) === true)
      return { harness: entry.harness, logs: entry.logs };
  }
  return undefined;
}

export function harnessOf(service: string): HarnessID | undefined {
  return logOwnerOf(service)?.harness;
}

export function sessionEventOf(record: LogRecord): SessionEvent | undefined {
  const owner = logOwnerOf(record.service);
  if (owner === undefined) return undefined;
  const sessionID = text(record.attributes, owner.logs.sessionKey);
  if (sessionID === '') return undefined;
  return owner.logs.event(record, sessionID);
}
