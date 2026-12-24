import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { attributesOf, millisOfNanos, scalarOf } from '@better-effect/zf-harness-contract/otel';
import type { Attributes, LogRecord } from '@better-effect/zf-harness-contract/otel';

export { attributesOf, millisOfNanos } from '@better-effect/zf-harness-contract/otel';
export type { Attributes, LogRecord } from '@better-effect/zf-harness-contract/otel';

const SERVICE_NAME = 'service.name';
const EVENT_TIMESTAMP = 'event.timestamp';

function timeOf(record: UnknownRecord, attributes: Attributes): number {
  const own = millisOfNanos(record['timeUnixNano']);
  if (own > 0) return own;
  const stamp = attributes[EVENT_TIMESTAMP];
  const parsed = typeof stamp === 'string' ? Date.parse(stamp) : Number.NaN;
  if (!Number.isNaN(parsed)) return parsed;
  return millisOfNanos(record['observedTimeUnixNano']);
}

function recordsOf(value: unknown, key: string): readonly UnknownRecord[] {
  if (!isRecord(value)) return [];
  const list = value[key];
  return isArray(list) ? list.filter((entry) => isRecord(entry)) : [];
}

function bodyOf(record: UnknownRecord): string {
  const body = scalarOf(record['body']);
  return typeof body === 'string' ? body : '';
}

export function logRecordsOf(line: unknown): readonly LogRecord[] {
  const records: LogRecord[] = [];
  for (const resourceLogs of recordsOf(line, 'resourceLogs')) {
    const resource = resourceLogs['resource'];
    const resourceAttributes = attributesOf(
      isRecord(resource) ? resource['attributes'] : undefined,
    );
    const service = resourceAttributes[SERVICE_NAME];
    for (const scopeLogs of recordsOf(resourceLogs, 'scopeLogs')) {
      for (const record of recordsOf(scopeLogs, 'logRecords')) {
        const attributes = attributesOf(record['attributes']);
        records.push({
          service: typeof service === 'string' ? service : '',
          time: timeOf(record, attributes),
          body: bodyOf(record),
          attributes,
        });
      }
    }
  }
  return records;
}
