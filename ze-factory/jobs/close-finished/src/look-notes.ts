import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';

const VERSION = 1;

export function looksOf(value: unknown): ReadonlyMap<number, string> {
  if (!isRecord(value) || value['version'] !== VERSION) return new Map();
  const looks = value['looks'];
  if (!isRecord(looks)) return new Map();
  return new Map(
    Object.entries(looks).flatMap(([number, at]): readonly (readonly [number, string])[] =>
      isNumber(Number(number)) && isString(at) ? [[Number(number), at]] : [],
    ),
  );
}

export function storedLooks(looks: ReadonlyMap<number, string>): object {
  return { version: VERSION, looks: Object.fromEntries(looks) };
}
