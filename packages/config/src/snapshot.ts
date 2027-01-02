import { err, ok, settleSync } from '@better-effect/core';
import type { Err, Ok } from '@better-effect/core';
import { ConfigError } from './config-error.ts';

const NOT_AN_OBJECT = 'the config source must give an object';
const UNREADABLE = 'the config value cannot be read';
const CIRCULAR = 'the config value refers to itself';
const ARRAY_LENGTH_LIMIT = 2 ** 32 - 1;
const DATA = Object.freeze({ enumerable: true, writable: true, configurable: true });

type Copy<A> = Ok<A> | Err<ConfigError>;

export type Settled<A> = Ok<A> | { readonly kind: 'defect'; readonly defect: unknown };

export interface Given {
  readonly value: unknown;
  readonly readings: Map<PropertyKey, Settled<unknown>>;
}

interface Place {
  readonly path: readonly PropertyKey[];
  readonly ancestors: ReadonlySet<object>;
  readonly readings?: Given['readings'] | undefined;
}

function stopped(
  message: string,
  path: readonly PropertyKey[],
  thrown?: { readonly cause: unknown },
): Err<ConfigError> {
  return err(new ConfigError({ issues: [{ message, path }], ...thrown }));
}

function settledAt<A>(path: readonly PropertyKey[], settled: Settled<A>): Copy<A> {
  return settled.kind === 'ok' ? settled : stopped(UNREADABLE, path, { cause: settled.defect });
}

function readAt<A>(path: readonly PropertyKey[], read: () => A): Copy<A> {
  return settledAt(path, settleSync(read));
}

type Shape =
  | { readonly kind: 'array'; readonly list: readonly unknown[] }
  | { readonly kind: 'plain' | 'other' };

function shapeOf(value: object): Shape {
  if (Array.isArray(value)) return { kind: 'array', list: value };
  const prototype = Reflect.getPrototypeOf(value);
  const plain = prototype === null || Reflect.getPrototypeOf(prototype) === null;
  return { kind: plain ? 'plain' : 'other' };
}

function isOwn(holder: object, key: PropertyKey): boolean {
  return Reflect.getOwnPropertyDescriptor(holder, key)?.enumerable === true;
}

export function readInto(
  readings: Given['readings'],
  holder: object,
  key: string,
): Settled<Settled<unknown>> {
  const own = settleSync(() => isOwn(holder, key));
  if (own.kind !== 'ok') return own;
  const reading = settleSync((): unknown => Reflect.get(holder, key));
  if (own.value) readings.set(key, reading);
  return ok(reading);
}

function copyChild(holder: object, key: string | number, place: Place): Copy<unknown> {
  const path = [...place.path, key];
  const own = readAt(path, () => isOwn(holder, key));
  if (own.kind !== 'ok') return own;
  if (!own.value) return ok(undefined);
  const reading = place.readings?.get(key) ?? settleSync((): unknown => Reflect.get(holder, key));
  const read = settledAt(path, reading);
  if (read.kind !== 'ok') return read;
  return copyValue(read.value, { path, ancestors: place.ancestors });
}

function isIndex(key: string): boolean {
  const index = Number(key) >>> 0;
  return index < ARRAY_LENGTH_LIMIT && String(index) === key;
}

function copyKeys(
  target: object,
  holder: object,
  keys: readonly string[],
  place: Place,
): Copy<object> {
  for (const key of keys) {
    const copied = copyChild(holder, key, place);
    if (copied.kind !== 'ok') return copied;
    if (copied.value !== undefined) {
      Object.defineProperty(target, key, { ...DATA, value: copied.value });
    }
  }
  return ok(target);
}

function copyArray(list: readonly unknown[], place: Place): Copy<object> {
  const length = readAt(place.path, () => list.length);
  if (length.kind !== 'ok') return length;
  if (
    typeof length.value !== 'number' ||
    !Number.isInteger(length.value) ||
    length.value < 0 ||
    length.value > ARRAY_LENGTH_LIMIT
  ) {
    return stopped(UNREADABLE, place.path);
  }
  const keys = readAt(place.path, () => Object.keys(list).filter((key) => !isIndex(key)));
  if (keys.kind !== 'ok') return keys;
  const target: unknown[] = [];
  for (let index = 0; index < length.value; index += 1) {
    const copied = copyChild(list, index, place);
    if (copied.kind !== 'ok') return copied;
    target.push(copied.value);
  }
  return copyKeys(target, list, keys.value, place);
}

function copyObject(value: object, place: Place): Copy<object> {
  const keys = readAt(place.path, () => Object.keys(value));
  if (keys.kind !== 'ok') return keys;
  const target = {};
  Reflect.setPrototypeOf(target, null);
  return copyKeys(target, value, keys.value, place);
}

function copyValue(value: unknown, place: Place): Copy<unknown> {
  if (typeof value !== 'object' || value === null) return ok(value);
  if (place.ancestors.has(value)) return stopped(CIRCULAR, place.path);
  const shape = readAt(place.path, () => shapeOf(value));
  if (shape.kind !== 'ok') return shape;
  if (shape.value.kind === 'other') return ok(value);
  const inside = { path: place.path, ancestors: new Set([...place.ancestors, value]) };
  return shape.value.kind === 'array'
    ? copyArray(shape.value.list, inside)
    : copyObject(value, inside);
}

export function snapshotOf({ value, readings }: Given): Copy<object> {
  if (typeof value !== 'object' || value === null) return stopped(NOT_AN_OBJECT, []);
  return copyObject(value, { path: [], ancestors: new Set([value]), readings });
}
