import { isArray, isRecord, isString } from '@better-effect/kernel/guards';

export function namesIn(
  source: unknown,
  key: string,
  fallback: readonly string[],
): readonly string[] | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = source[key];
  if (!isArray(found)) return undefined;
  const names: string[] = [];
  for (const item of found) {
    if (!isString(item) || item === '') return undefined;
    names.push(item);
  }
  return names;
}
