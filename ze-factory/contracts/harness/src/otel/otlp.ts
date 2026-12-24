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
const DIGITS: Readonly<RegExp> = Object.freeze(/^\d+$/u);

export function scalarOf(value: unknown): string | number | boolean | undefined {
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
  if (typeof value !== 'string' || !DIGITS.test(value)) return 0;
  return Number(BigInt(value) / NANOS_IN_MILLI);
}

export function listOf(value: UnknownRecord, key: string): readonly UnknownRecord[] {
  const list = value[key];
  return isArray(list) ? list.filter((entry) => isRecord(entry)) : [];
}

export function serviceOf(resourceSpans: UnknownRecord): string {
  const resource = resourceSpans['resource'];
  const name = attributesOf(isRecord(resource) ? resource['attributes'] : undefined)[SERVICE_NAME];
  return typeof name === 'string' ? name : '';
}
