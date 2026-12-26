import { err, ok, settleSync } from '@better-effect/core';
import type { Err, Ok } from '@better-effect/core';
import { ConfigError } from './config-error.ts';

const NOT_AN_OBJECT = 'the config source must give an object';
const UNREADABLE = 'the config value cannot be read';
const CIRCULAR = 'the config value refers to itself';

type Copy<A> = Ok<A> | Err<ConfigError>;

interface Place {
  readonly path: readonly PropertyKey[];
  readonly ancestors: ReadonlySet<object>;
}

function stopped(
  message: string,
  path: readonly PropertyKey[],
  thrown?: { readonly cause: unknown },
): Err<ConfigError> {
  return err(new ConfigError({ issues: [{ message, path }], ...thrown }));
}

function readAt<A>(path: readonly PropertyKey[], read: () => A): Copy<A> {
  const settled = settleSync(read);
  return settled.kind === 'ok' ? settled : stopped(UNREADABLE, path, { cause: settled.defect });
}

function shapeOf(value: object): 'array' | 'plain' | 'other' {
  if (Array.isArray(value)) return 'array';
  const prototype = Reflect.getPrototypeOf(value);
  return prototype === null || Reflect.getPrototypeOf(prototype) === null ? 'plain' : 'other';
}

function copyChild(holder: object, key: string | number, place: Place): Copy<unknown> {
  const path = [...place.path, key];
  const read = readAt(path, (): unknown => Reflect.get(holder, key));
  if (read.kind !== 'ok') return read;
  return copyValue(read.value, { path, ancestors: place.ancestors });
}

function copyArray(list: readonly unknown[], place: Place): Copy<unknown[]> {
  const length = readAt(place.path, () => list.length);
  if (length.kind !== 'ok') return length;
  const target: unknown[] = [];
  for (let index = 0; index < length.value; index += 1) {
    const copied = copyChild(list, index, place);
    if (copied.kind !== 'ok') return copied;
    target.push(copied.value);
  }
  return ok(target);
}

function copyObject(value: object, place: Place): Copy<object> {
  const keys = readAt(place.path, () => Object.keys(value));
  if (keys.kind !== 'ok') return keys;
  const target: Record<string, unknown> = {};
  Reflect.setPrototypeOf(target, null);
  for (const key of keys.value) {
    const copied = copyChild(value, key, place);
    if (copied.kind !== 'ok') return copied;
    if (copied.value !== undefined) target[key] = copied.value;
  }
  return ok(target);
}

function copyValue(value: unknown, place: Place): Copy<unknown> {
  if (typeof value !== 'object' || value === null) return ok(value);
  if (place.ancestors.has(value)) return stopped(CIRCULAR, place.path);
  const shape = readAt(place.path, () => shapeOf(value));
  if (shape.kind !== 'ok') return shape;
  if (shape.value === 'other') return ok(value);
  const inside = { path: place.path, ancestors: new Set([...place.ancestors, value]) };
  return Array.isArray(value) ? copyArray(value, inside) : copyObject(value, inside);
}

export function snapshotOf(value: unknown): Copy<object> {
  if (typeof value !== 'object' || value === null) return stopped(NOT_AN_OBJECT, []);
  return copyObject(value, { path: [], ancestors: new Set([value]) });
}
