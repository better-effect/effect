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

export function maskedRecord(
  record: Readonly<Record<string, JSONValue>>,
): Readonly<Record<string, JSONValue>> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key,
      SECRET_KEY.test(key) ? MASK : maskedValue(value),
    ]),
  );
}
