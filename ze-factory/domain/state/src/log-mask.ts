import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';

export const MASK = '***';
export const SECRET_KEY: Readonly<RegExp> = Object.freeze(
  /(?:KEY|TOKEN|SECRET|PASSWORD|Key|Token|Secret|Password)$|^(?:token|secret|password|authorization)$/u,
);

export function maskedText(text: string): string {
  const tokens =
    /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|\b(?:sk|xai)-[A-Za-z0-9_-]{20,}|\bAKIA[A-Z0-9]{16}\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/gu;
  const named =
    /([Aa]uthorization: *(?:[A-Za-z]+ +)?|[Bb]earer +(?=\S{16})|\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)=|:\/\/[^\s/:@]*:(?=[^\s/@]+@))[^\s"'@]+/gu;
  return text
    .replaceAll(tokens, MASK)
    .replaceAll(named, (_whole, name: string) => `${name}${MASK}`);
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
