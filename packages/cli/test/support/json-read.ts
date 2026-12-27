import assert from 'node:assert/strict';

export type JsonRecord = Readonly<Record<string, unknown>>;
export type Check<Value> = (value: unknown) => value is Value;
export type Guarded<Guard> = Guard extends Check<infer Value> ? Value : never;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const isString: Check<string> = (value): value is string => typeof value === 'string';
export const isNumber: Check<number> = (value): value is number => typeof value === 'number';
export const isBoolean: Check<boolean> = (value): value is boolean => typeof value === 'boolean';
export const isPresent: Check<unknown> = (value): value is unknown => value !== undefined;

export function isListOf<Value>(check: Check<Value>): Check<readonly Value[]> {
  return (value): value is readonly Value[] =>
    Array.isArray(value) && value.every((entry) => check(entry));
}

export function isMapOf<Value>(check: Check<Value>): Check<Readonly<Record<string, Value>>> {
  return (value): value is Readonly<Record<string, Value>> =>
    isRecord(value) && Object.values(value).every((entry) => check(entry));
}

export function isOptional<Value>(check: Check<Value>): Check<Value | undefined> {
  return (value): value is Value | undefined => value === undefined || check(value);
}

export function hasFields<Fields extends Readonly<Record<string, Check<unknown>>>>(
  fields: Fields,
): Check<{ readonly [Key in keyof Fields]: Guarded<Fields[Key]> }> {
  return (value): value is { readonly [Key in keyof Fields]: Guarded<Fields[Key]> } =>
    isRecord(value) && Object.entries(fields).every(([key, check]) => check(value[key]));
}

export const isStringList = isListOf(isString);
export const isStringMap = isMapOf(isString);
export const isNumberMap = isMapOf(isNumber);

export const isManifest = hasFields({
  dependencies: isOptional(isStringMap),
  devDependencies: isOptional(isStringMap),
  scripts: isOptional(isStringMap),
  pnpm: isOptional(isRecord),
});

export function readJson<Value>(text: string, check: Check<Value>, label: string): Value {
  const parsed: unknown = JSON.parse(text);
  assert(check(parsed), `${label} does not have the shape the test reads`);
  return parsed;
}
