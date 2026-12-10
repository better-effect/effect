import process from 'node:process';
import { callbackify } from 'node:util';

export type PropertyState = PropertyDescriptor & { readonly current?: unknown };

export interface OwnerState {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyState>;
}

export type Snapshot = ReadonlyMap<object, OwnerState>;

export type WatchedObjects = ReadonlyMap<object, string>;

const COMPARED_FIELDS = Object.freeze([
  'value',
  'get',
  'set',
  'writable',
  'enumerable',
  'configurable',
  'current',
] as const);

type ComparedState = Readonly<Partial<Record<(typeof COMPARED_FIELDS)[number], unknown>>>;

function descriptionGetter(): () => unknown {
  const getter = Reflect.getOwnPropertyDescriptor(Symbol.prototype, 'description')?.get;
  return typeof getter === 'function' ? getter : () => undefined;
}

const KeptMap = Map;
const KeptString = String;
const globalObject: object = globalThis;
const { apply, ownKeys, getOwnPropertyDescriptor, getPrototypeOf, isExtensible, setPrototypeOf } =
  Reflect;
const sameValue: (left: unknown, right: unknown) => boolean = Object.freeze(
  Reflect.get(Object, 'is').bind(undefined),
);
const stringify: (value: string) => string = Object.freeze(
  Reflect.get(JSON, 'stringify').bind(undefined),
);
const mapGet: <K, V>(map: ReadonlyMap<K, V>, key: K) => V | undefined = Object.freeze(
  Function.prototype.call.bind(Reflect.get(Map.prototype, 'get')),
);
const mapSet: (map: unknown, key: unknown, value: unknown) => unknown = Object.freeze(
  Function.prototype.call.bind(Reflect.get(Map.prototype, 'set')),
);
const mapHas: (map: unknown, key: unknown) => boolean = Object.freeze(
  Function.prototype.call.bind(Reflect.get(Map.prototype, 'has')),
);
const mapForEach: <K, V>(map: ReadonlyMap<K, V>, visit: (value: V, key: K) => void) => void =
  Object.freeze(Function.prototype.call.bind(Reflect.get(Map.prototype, 'forEach')));
const arrayPush: (lines: unknown, item: string) => number = Object.freeze(
  Function.prototype.call.bind(Reflect.get(Array.prototype, 'push')),
);
const arraySort: (lines: unknown) => unknown = Object.freeze(
  Function.prototype.call.bind(Reflect.get(Array.prototype, 'sort')),
);
const symbolDescription: (symbol: symbol) => unknown = Object.freeze(
  Function.prototype.call.bind(descriptionGetter()),
);
const writeOut = Object.freeze(process.stdout.write.bind(process.stdout));
const exit = Object.freeze(process.exit.bind(process));
const writeErr = Object.freeze(process.stderr.write.bind(process.stderr));

function lookup<K, V>(map: ReadonlyMap<K, V>, key: K): V | undefined {
  return mapGet(map, key);
}

function has<K, V>(map: ReadonlyMap<K, V>, key: K): boolean {
  return mapHas(map, key);
}

function store<K, V>(map: Map<K, V>, key: K, value: V): void {
  mapSet(map, key, value);
}

function visitEach<K, V>(map: ReadonlyMap<K, V>, visit: (value: V, key: K) => void): void {
  mapForEach(map, visit);
}

function append(lines: string[], line: string): void {
  arrayPush(lines, line);
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function dataValue(owner: object, key: PropertyKey): unknown {
  return Reflect.getOwnPropertyDescriptor(owner, key)?.value;
}

function labelOf(value: object, label: string): string {
  if (typeof value !== 'function' || !label.endsWith('.[[Prototype]]')) return label;
  const name = dataValue(value, 'name');
  return typeof name === 'string' && name !== '' ? name : label;
}

function watch(found: Map<object, string>, value: object, label: string): void {
  if (found.has(value)) return;
  const used = labelOf(value, label);
  found.set(value, used);
  const parent = Reflect.getPrototypeOf(value);
  if (parent !== null) watch(found, parent, `${used}.[[Prototype]]`);
  const instances = dataValue(value, 'prototype');
  if (isObject(instances)) watch(found, instances, `${used}.prototype`);
}

function watchMembers(found: Map<object, string>, namespace: object, label: string): void {
  for (const key of Reflect.ownKeys(namespace)) {
    const member = dataValue(namespace, key);
    if (isObject(member)) watch(found, member, `${label}.${String(key)}`);
  }
}

function globalValue(key: PropertyKey): unknown {
  const descriptor = Reflect.getOwnPropertyDescriptor(globalThis, key);
  return descriptor?.get === undefined
    ? descriptor?.value
    : Reflect.apply(descriptor.get, globalThis, []);
}

function watchGlobal(found: Map<object, string>, key: PropertyKey): void {
  const value = globalValue(key);
  if (!isObject(value)) return;
  watch(found, value, String(key));
  if (typeof value !== 'function' && Reflect.getPrototypeOf(value) === Object.prototype) {
    watchMembers(found, value, String(key));
  }
}

function seeds(): readonly (readonly [unknown, string])[] {
  return [
    [Reflect.getPrototypeOf([][Symbol.iterator]()), 'ArrayIterator.prototype'],
    [Reflect.getPrototypeOf(new Map()[Symbol.iterator]()), 'MapIterator.prototype'],
    [Reflect.getPrototypeOf(new Set()[Symbol.iterator]()), 'SetIterator.prototype'],
    [Reflect.getPrototypeOf(''[Symbol.iterator]()), 'StringIterator.prototype'],
    [Reflect.getPrototypeOf(/a/[Symbol.matchAll]('a')), 'RegExpStringIterator.prototype'],
    [Reflect.getPrototypeOf(function* generator() {})?.constructor, 'GeneratorFunction'],
    [Reflect.getPrototypeOf(async () => {})?.constructor, 'AsyncFunction'],
    [Reflect.getPrototypeOf(async function* generator() {})?.constructor, 'AsyncGeneratorFunction'],
  ];
}

export function watchedObjects(): WatchedObjects {
  const found = new Map<object, string>();
  watch(found, Object.prototype, 'Object.prototype');
  watch(found, globalThis, 'globalThis');
  for (const [value, label] of seeds()) {
    if (isObject(value)) watch(found, value, label);
  }
  const keys = Reflect.ownKeys(globalThis).toSorted((left, right) =>
    String(left).localeCompare(String(right)),
  );
  for (const key of keys) watchGlobal(found, key);
  return found;
}

function propertyState(owner: object, key: PropertyKey): PropertyState {
  const state: PropertyDescriptor & { current?: unknown } =
    getOwnPropertyDescriptor(owner, key) ?? {};
  setPrototypeOf(state, null);
  const fields: ComparedState = state;
  if (owner === globalObject && typeof fields.get === 'function' && fields.set !== undefined) {
    state.current = apply(fields.get, owner, []);
  }
  return state;
}

function ownerState(owner: object): OwnerState {
  const properties = new KeptMap<PropertyKey, PropertyState>();
  const keys = ownKeys(owner);
  // eslint-disable-next-line @typescript-eslint/prefer-for-of -- index loop avoids the array iterator that probed code can replace
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (key !== undefined) store(properties, key, propertyState(owner, key));
  }
  return { prototype: getPrototypeOf(owner), extensible: isExtensible(owner), properties };
}

export function snapshotObjects(objects: readonly object[]): Snapshot {
  const result = new KeptMap<object, OwnerState>();
  // eslint-disable-next-line @typescript-eslint/prefer-for-of -- index loop avoids the array iterator that probed code can replace
  for (let index = 0; index < objects.length; index += 1) {
    const owner = objects[index];
    if (owner !== undefined) store(result, owner, ownerState(owner));
  }
  return result;
}

function differs(before: ComparedState, after: ComparedState | undefined): boolean {
  // eslint-disable-next-line @typescript-eslint/prefer-for-of -- index loop avoids the array iterator that probed code can replace
  for (let index = 0; index < COMPARED_FIELDS.length; index += 1) {
    const field = COMPARED_FIELDS[index];
    if (field !== undefined && !sameValue(before[field], after?.[field])) return true;
  }
  return false;
}

function keyText(key: PropertyKey): string {
  if (typeof key !== 'symbol') return `.${KeptString(key)}`;
  const description = symbolDescription(key);
  return `[Symbol(${typeof description === 'string' ? description : ''})]`;
}

function diffProperties(lines: string[], label: string, was: OwnerState, now: OwnerState): void {
  visitEach(was.properties, (state, key) => {
    if (!has(now.properties, key)) append(lines, `removed ${label}${keyText(key)}`);
    else if (differs(state, lookup(now.properties, key))) {
      append(lines, `changed ${label}${keyText(key)}`);
    }
  });
  visitEach(now.properties, (_state, key) => {
    if (!has(was.properties, key)) append(lines, `added ${label}${keyText(key)}`);
  });
}

function diffOwner(lines: string[], label: string, was: OwnerState, now: OwnerState): void {
  if (!sameValue(was.prototype, now.prototype)) append(lines, `changed ${label}.[[Prototype]]`);
  if (!sameValue(was.extensible, now.extensible)) append(lines, `changed ${label}.[[Extensible]]`);
  diffProperties(lines, label, was, now);
}

export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  labels: WatchedObjects,
): readonly string[] {
  const lines: string[] = [];
  visitEach(before, (was, owner) => {
    const label = lookup(labels, owner) ?? 'unlabelled object';
    const now = lookup(after, owner);
    if (now === undefined) append(lines, `removed ${label}`);
    else diffOwner(lines, label, was, now);
  });
  arraySort(lines);
  return lines;
}

function report(lines: readonly string[]): void {
  let text = '';
  for (let index = 0; index < lines.length; index += 1) {
    text += `${index === 0 ? '' : ','}${stringify(lines[index] ?? '')}`;
  }
  writeOut(`[${text}]`, () => exit(0));
}

async function probe(moduleUrl: string): Promise<void> {
  snapshotObjects(Array.from(watchedObjects().keys()));
  const labels = watchedObjects();
  const owners = Array.from(labels.keys());
  const before = snapshotObjects(owners);
  await import(moduleUrl);
  report(diffSnapshots(before, snapshotObjects(owners), labels));
}

function fail(error: Error | null): void {
  if (error === null) return;
  writeErr(`${error.stack ?? error.message}\n`, () => exit(1));
}

if (process.argv[1] === import.meta.filename && process.argv[2] !== undefined) {
  callbackify(probe)(process.argv[2], fail);
}
