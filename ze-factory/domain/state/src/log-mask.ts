import { isRecord } from '@better-effect/kernel/guards';
import { withoutTokens } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';

export const MASK = '***';
export const SECRET_KEY: Readonly<RegExp> = Object.freeze(
  /(?:KEY|TOKEN|SECRET|PASSWORD|Key|Token|Secret|Password)$|^(?:token|secret|password|authorization)$/u,
);

export function maskedText(text: string): string {
  return withoutTokens(text, MASK);
}

function maskedValue(value: JSONValue): JSONValue {
  if (typeof value === 'string') return maskedText(value);
  if (Array.isArray(value)) return value.map(maskedValue);
  return isRecord(value) ? maskedRecord(value) : value;
}

function maskedName(name: string, taken: Set<string>): string {
  const masked = maskedText(name);
  if (masked === name) return name;
  let free = masked;
  for (let count = 2; taken.has(free); count += 1) free = `${masked} (${String(count)})`;
  taken.add(free);
  return free;
}

export function maskedRecord(
  record: Readonly<Record<string, JSONValue>>,
): Readonly<Record<string, JSONValue>> {
  const taken = new Set(Object.keys(record));
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      maskedName(key, taken),
      SECRET_KEY.test(key) ? MASK : maskedValue(value),
    ]),
  );
}
