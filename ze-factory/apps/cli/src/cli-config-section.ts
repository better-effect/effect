import { notImplemented } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { PoolSize } from '@better-effect/zf-model';

export interface Section {
  readonly has: (key: string) => boolean;
  readonly whole: (key: string, fallback: number, min?: number) => number;
  readonly flag: (key: string, fallback: boolean) => boolean;
  readonly word: <W extends string>(key: string, words: readonly W[], fallback: W) => W;
  readonly part: (key: string) => Section;
}

type Field<Value> = (at: Section, key: string) => Value;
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

export const sectionOf: (source: unknown, path: string, problems: string[]) => Section =
  notImplemented;

export const wholeIn: (
  source: unknown,
  key: string,
  fallback: number,
  min?: number,
) => number | undefined = notImplemented;

export const poolSizeIn: (
  source: unknown,
  key: string,
  fallback: PoolSize,
) => PoolSize | undefined = notImplemented;

export const fractionIn: (source: unknown, key: string, fallback: number) => number | undefined =
  notImplemented;

export const whole: (fallback: number, options?: { readonly min?: number }) => Field<number> =
  notImplemented;

export const flag: (fallback: boolean) => Field<boolean> = notImplemented;

export const optional: <Value>(field: Field<Value>, omit?: Value) => Field<Value | undefined> =
  notImplemented;

const sectionTable: <Shape extends Fields>(fields: Shape) => SectionTable<Values<Shape>> =
  notImplemented;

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
