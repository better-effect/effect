import { text } from '@better-effect/zf-harness-contract/otel';
import type {
  HarnessTelemetry,
  LogReader,
  LogRecord,
  SessionEvent,
} from '@better-effect/zf-harness-contract/otel';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';

interface LogOwner {
  readonly harness: HarnessID;
  readonly logs: LogReader;
}

export function logOwnerOf(
  entries: readonly HarnessTelemetry[],
  service: string,
): LogOwner | undefined {
  for (const entry of entries) {
    if (entry.logs?.ownsService(service) === true)
      return { harness: entry.harness, logs: entry.logs };
  }
  return undefined;
}

export function harnessOf(
  entries: readonly HarnessTelemetry[],
  service: string,
): HarnessID | undefined {
  return logOwnerOf(entries, service)?.harness;
}

export function sessionEventOf(
  entries: readonly HarnessTelemetry[],
  record: LogRecord,
): SessionEvent | undefined {
  const owner = logOwnerOf(entries, record.service);
  if (owner === undefined) return undefined;
  const sessionID = text(record.attributes, owner.logs.sessionKey);
  if (sessionID === '') return undefined;
  return owner.logs.event(record, sessionID);
}
