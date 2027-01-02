import { settleSync } from '@better-effect/kernel';
import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { AUTO_SIZE, isHarnessID } from '@better-effect/zf-model';
import type { HarnessID, PoolSize } from '@better-effect/zf-model';

type ReadValue<Value> = (found: unknown, path: string, problems: string[]) => Value;

interface RatioBounds {
  readonly min: number;
  readonly max: number;
  readonly excludeMin?: boolean;
  readonly excludeMax?: boolean;
  readonly required?: boolean;
}

export interface Section {
  readonly read: <Value>(key: string, take: ReadValue<Value>) => Value;
  readonly has: (key: string) => boolean;
  readonly whole: (key: string, fallback: number, min?: number) => number;
  readonly flag: (key: string, fallback: boolean) => boolean;
  readonly word: <W extends string>(key: string, words: readonly W[], fallback: W) => W;
  readonly part: (key: string) => Section;
  readonly list: <Item>(
    key: string,
    fallback: readonly Item[],
    accept: Accept<Item>,
  ) => readonly Item[];
  readonly refuse: (key: string, why?: string) => void;
}

type Field<Value> = (at: Section, key: string) => Value;
type Accept<Item> = (found: readonly unknown[]) => readonly Item[] | undefined;
type Fields = Readonly<Record<string, Field<unknown>>>;
type Values<Shape extends Fields> = {
  readonly [
    Key in keyof Shape as undefined extends ReturnType<Shape[Key]> ? never : Key
  ]: ReturnType<Shape[Key]>;
} & {
  readonly [Key in keyof Shape as undefined extends ReturnType<Shape[Key]> ? Key : never]?: Exclude<
    ReturnType<Shape[Key]>,
    undefined
  >;
};

export interface SectionTable<Value> {
  readonly keys: { readonly [Key in keyof Value]-?: 'value' };
  readonly read: (source: unknown, path: string, problems: string[]) => Value;
}

export function wholeIn(
  source: unknown,
  key: string,
  fallback: number,
  min = 1,
): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  const valid = found !== undefined && Number.isInteger(found) && found >= min;
  return valid ? found : undefined;
}

function sizeOf(found: unknown, max?: number): PoolSize | undefined {
  if (found === AUTO_SIZE) return AUTO_SIZE;
  if (!isNumber(found) || !Number.isInteger(found) || found < 0) return undefined;
  if (max !== undefined && found > max) return undefined;
  return found;
}

export function poolSizeIn(source: unknown, key: string, fallback: PoolSize): PoolSize | undefined {
  if (isRecord(source) && source[key] === AUTO_SIZE) return AUTO_SIZE;
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  return sizeOf(source[key]);
}

export function fractionIn(source: unknown, key: string, fallback: number): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  return found !== undefined && found >= 0 && found <= 1 ? found : undefined;
}

export function sectionOf(source: unknown, path: string, problems: string[]): Section {
  const named = (key: string): string => (path === '' ? key : `${path}.${key}`);
  return {
    read: <Value>(key: string, take: ReadValue<Value>): Value => {
      const found = isRecord(source) && Object.hasOwn(source, key) ? source[key] : undefined;
      return take(found, named(key), problems);
    },
    has: (key) => isRecord(source) && Object.hasOwn(source, key),
    whole: (key, fallback, min) => {
      const found = wholeIn(source, key, fallback, min);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    flag: (key, fallback) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = propertyOf(source, key, isBoolean);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    word: (key, words, fallback) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = words.find((word) => word === source[key]);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    part: (key) => {
      const found = isRecord(source) && Object.hasOwn(source, key) ? source[key] : {};
      if (!isRecord(found)) problems.push(named(key));
      return sectionOf(isRecord(found) ? found : {}, named(key), problems);
    },
    list: (key, fallback, accept) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = source[key];
      const taken = isArray(found) ? accept(found) : undefined;
      if (taken === undefined) problems.push(named(key));
      return taken ?? fallback;
    },
    refuse: (key, why = '') => {
      problems.push(`${named(key)}${why}`);
    },
  };
}

export function whole(fallback: number, options?: { readonly min?: number }): Field<number> {
  return (at, key) => at.whole(key, fallback, options?.min);
}

export function flag(fallback: boolean): Field<boolean> {
  return (at, key) => at.flag(key, fallback);
}

function listField<Item>(fallback: readonly Item[], accept: Accept<Item>): Field<readonly Item[]> {
  return (at, key) => at.list(key, fallback, accept);
}

export { listField as list };

export function optional<Value>(field: Field<Value>, omit?: Value): Field<Value | undefined> {
  return (at, key) => {
    if (!at.has(key)) return undefined;
    const value = field(at, key);
    return value === omit ? undefined : value;
  };
}

function sectionTable<Shape extends Fields>(fields: Shape): SectionTable<Values<Shape>>;
function sectionTable(fields: Fields): SectionTable<Readonly<Record<string, unknown>>> {
  const entries = Object.entries(fields);
  return {
    keys: Object.freeze(Object.fromEntries(entries.map(([name]) => [name, 'value' as const]))),
    read: (source, path, problems) => {
      const at = sectionOf(source, path, problems);
      const read = entries.map(([name, field]) => [name, field(at, name)] as const);
      return Object.fromEntries(read.filter(([, value]) => value !== undefined));
    },
  };
}

export { sectionTable as section };

export function sectionRecordIn(
  root: unknown,
  key: string,
  problems: string[],
): Record<string, unknown> | undefined {
  if (!isRecord(root) || !Object.hasOwn(root, key)) return undefined;
  const section = root[key];
  if (isRecord(section)) return section;
  problems.push(key);
  return undefined;
}

export function sectionListIn(
  root: unknown,
  key: string,
  problems: string[],
): readonly unknown[] | undefined {
  if (!isRecord(root) || !Object.hasOwn(root, key)) return undefined;
  const list = root[key];
  if (isArray(list)) return list;
  problems.push(key);
  return undefined;
}

function ratioOutside(
  value: number,
  min: number,
  max: number,
  excludeMin: boolean,
  excludeMax: boolean,
): boolean {
  const below = excludeMin ? value <= min : value < min;
  const above = excludeMax ? value >= max : value > max;
  return below || above;
}

export function ratio(fallback: number, bounds: RatioBounds): Field<number> {
  const min = bounds.min;
  const max = bounds.max;
  const excludeMin = bounds.excludeMin === true;
  const excludeMax = bounds.excludeMax === true;
  const required = bounds.required === true;
  return (at, key) =>
    at.read(key, (found, path, problems) => {
      const value = isNumber(found) && Number.isFinite(found) ? found : undefined;
      if (value !== undefined && !ratioOutside(value, min, max, excludeMin, excludeMax)) {
        return value;
      }
      if (found !== undefined || required) problems.push(path);
      return fallback;
    });
}

export function poolSize(fallback: PoolSize, max?: number): Field<PoolSize> {
  return (at, key) =>
    at.read(key, (found, path, problems) => {
      if (found === undefined) return fallback;
      const size = sizeOf(found, max);
      if (size !== undefined) return size;
      problems.push(path);
      return fallback;
    });
}

export function pattern(found: readonly unknown[]): readonly string[] | undefined {
  const sources = found.filter(isString);
  const rejected =
    sources.length !== found.length || sources.some((value) => !usablePattern(value));
  return rejected ? undefined : sources;
}

function usablePattern(value: string): boolean {
  return value !== '' && settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}

function uniqueHarnesses(found: readonly unknown[]): readonly HarnessID[] | undefined {
  const names: HarnessID[] = [];
  const seen = new Set<HarnessID>();
  for (const item of found) {
    if (!isHarnessID(item) || seen.has(item)) return undefined;
    seen.add(item);
    names.push(item);
  }
  return names;
}

export function harnesses(fallback: readonly HarnessID[]): Field<readonly HarnessID[]> {
  return (at, key) => at.list(key, fallback, uniqueHarnesses);
}
