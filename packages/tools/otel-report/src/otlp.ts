import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';

export type Attributes = Readonly<Record<string, string | number | boolean>>;

export interface LogRecord {
  readonly service: string;
  readonly time: number;
  readonly body: string;
  readonly attributes: Attributes;
}

const NANOS_IN_MILLI = 1_000_000n;
const SERVICE_NAME = 'service.name';
const EVENT_TIMESTAMP = 'event.timestamp';

function scalarOf(value: unknown): string | number | boolean | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value['stringValue'] === 'string') return value['stringValue'];
  if (typeof value['boolValue'] === 'boolean') return value['boolValue'];
  if (typeof value['doubleValue'] === 'number') return value['doubleValue'];
  const int = value['intValue'];
  if (typeof int === 'number') return int;
  if (typeof int === 'string') return Number(int);
  return undefined;
}

export function attributesOf(list: unknown): Attributes {
  const attributes: Record<string, string | number | boolean> = {};
  if (!isArray(list)) return attributes;
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry['key'] !== 'string') continue;
    const value = scalarOf(entry['value']);
    if (value !== undefined) attributes[entry['key']] = value;
  }
  return attributes;
}

export function millisOfNanos(value: unknown): number {
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return 0;
  return Number(BigInt(value) / NANOS_IN_MILLI);
}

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
