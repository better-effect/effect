// Probe of global and prototype changes (G8 PC-056): imports one module in a fresh Node process and
// lists what the import added to, changed on or removed from `globalThis` and the built-ins.
// A test helper of `tools:test`.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** A property of a watched object; `current` is the value read from a global with a getter and a setter. */
export type PropertyState = PropertyDescriptor & { readonly current?: unknown };

/** The own state of one watched object. */
export interface OwnerState {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyState>;
}

/** State of the watched objects, by identity. */
export type Snapshot = ReadonlyMap<object, OwnerState>;

/** Watched objects and the label each one is printed with. */
export type WatchedObjects = ReadonlyMap<object, string>;

/** Options of one probe. */
export interface GlobalChangesOptions {
  /** Bound of the child process: a positive whole number of milliseconds. */
  readonly timeoutMs?: number;
}

/** A module or a manifest could not be probed, so nothing about it may be reported clean. */
export class GlobalProbeError extends Error {
  override readonly name = 'GlobalProbeError';
}

/** The export condition that points at our source files. */
export const SOURCE_CONDITION = '@better-effect/source';

/** Export conditions that name a JavaScript file, the preferred one first. */
export const ENTRY_CONDITIONS: readonly string[] = [SOURCE_CONDITION, 'import', 'default'];

/** Default bound of one child probe, in milliseconds. */
export const PROBE_TIMEOUT_MS = 30_000;

/** The export of a manifest, which is data and not a module. */
const MANIFEST_SUBPATH = './package.json';

/** The descriptor fields that must stay the same. */
const COMPARED_FIELDS = [
  'value',
  'get',
  'set',
  'writable',
  'enumerable',
  'configurable',
  'current',
] as const;

/** The compared fields of one property; the accessors are plain values here, never methods. */
type ComparedState = Readonly<Partial<Record<(typeof COMPARED_FIELDS)[number], unknown>>>;

// Built-ins kept from the moment this module loads, so before any probed module can replace them.
// Everything that runs after the import uses only these, operators, template strings and index loops.
const KeptMap = Map;
const KeptString = String;
const globalObject: object = globalThis;
const { apply, ownKeys, getOwnPropertyDescriptor, getPrototypeOf, isExtensible, setPrototypeOf } =
  Reflect;
const sameValue: (left: unknown, right: unknown) => boolean = Reflect.get(Object, 'is');
const stringify: (value: string) => string = Reflect.get(JSON, 'stringify');
const mapGet: (key: unknown) => unknown = Reflect.get(Map.prototype, 'get');
const mapSet: (key: unknown, value: unknown) => unknown = Reflect.get(Map.prototype, 'set');
const mapHas: (key: unknown) => boolean = Reflect.get(Map.prototype, 'has');
const mapForEach: (visit: (value: unknown, key: unknown) => void) => void = Reflect.get(
  Map.prototype,
  'forEach',
);
const arrayPush: (item: string) => number = Reflect.get(Array.prototype, 'push');
const arraySort: () => unknown = Reflect.get(Array.prototype, 'sort');
const symbolDescription: (() => unknown) | undefined = Reflect.getOwnPropertyDescriptor(
  Symbol.prototype,
  'description',
)?.get;
const writeOut = process.stdout.write.bind(process.stdout);
const exit = process.exit.bind(process);

function lookup<K, V>(map: ReadonlyMap<K, V>, key: K): V | undefined {
  const found: unknown = apply(mapGet, map, [key]);
  return found as V | undefined;
}

function has<K, V>(map: ReadonlyMap<K, V>, key: K): boolean {
  return apply(mapHas, map, [key]);
}

function store<K, V>(map: Map<K, V>, key: K, value: V): void {
  apply(mapSet, map, [key, value]);
}

function visitEach<K, V>(map: ReadonlyMap<K, V>, visit: (value: V, key: K) => void): void {
  apply(mapForEach, map, [visit]);
}

function append(lines: string[], line: string): void {
  apply(arrayPush, lines, [line]);
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dataValue(owner: object, key: PropertyKey): unknown {
  return Reflect.getOwnPropertyDescriptor(owner, key)?.value;
}

// A function met only as a prototype, such as %TypedArray%, is better known by its own name.
function labelOf(value: object, label: string): string {
  if (typeof value !== 'function' || !label.endsWith('.[[Prototype]]')) return label;
  const name = dataValue(value, 'name');
  return typeof name === 'string' && name !== '' ? name : label;
}

// Adds the object, then its prototype chain, then its `prototype` object; each object once.
function watch(found: Map<object, string>, value: object, label: string): void {
  if (found.has(value)) return;
  const used = labelOf(value, label);
  found.set(value, used);
  const parent = Reflect.getPrototypeOf(value);
  if (parent !== null) watch(found, parent, `${used}.[[Prototype]]`);
  const instances = dataValue(value, 'prototype');
  if (isObject(instances)) watch(found, instances, `${used}.prototype`);
}

// The members of a namespace object such as `Intl`, one level deep.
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

// Intrinsics that no global property or prototype chain of a global reaches.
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

/** `globalThis` and every built-in object reachable from it. */
export function watchedObjects(): WatchedObjects {
  const found = new Map<object, string>();
  // First, because the first path to an object gives its label and the chain of `globalThis` ends here.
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
  // The kept call returns a fresh object, so it can be changed in place.
  const state: PropertyDescriptor & { current?: unknown } =
    getOwnPropertyDescriptor(owner, key) ?? {};
  // An absent field must not read something the probed module added to `Object.prototype`.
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
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (key !== undefined) store(properties, key, propertyState(owner, key));
  }
  return { prototype: getPrototypeOf(owner), extensible: isExtensible(owner), properties };
}

/** The prototype link, extensibility and own properties of each object. */
export function snapshotObjects(objects: readonly object[]): Snapshot {
  const result = new KeptMap<object, OwnerState>();
  for (let index = 0; index < objects.length; index += 1) {
    const owner = objects[index];
    if (owner !== undefined) store(result, owner, ownerState(owner));
  }
  return result;
}

function differs(before: ComparedState, after: ComparedState | undefined): boolean {
  for (let index = 0; index < COMPARED_FIELDS.length; index += 1) {
    const field = COMPARED_FIELDS[index];
    if (field !== undefined && !sameValue(before[field], after?.[field])) return true;
  }
  return false;
}

function keyText(key: PropertyKey): string {
  if (typeof key !== 'symbol') return `.${KeptString(key)}`;
  const description =
    symbolDescription === undefined ? undefined : apply(symbolDescription, key, []);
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

/** One sorted line for each added, changed or removed part of a watched object. */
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
  apply(arraySort, lines, []);
  return lines;
}

// `execFileSync` reads 0 as no deadline at all, so only a value that bounds the child may reach it.
function probeBound(moduleUrl: string, timeoutMs: number): number {
  if (Number.isSafeInteger(timeoutMs) && timeoutMs >= 1) return timeoutMs;
  throw new GlobalProbeError(
    `cannot probe ${moduleUrl}: timeoutMs must be a positive whole number of milliseconds, got ${String(timeoutMs)}`,
  );
}

function probeFailure(moduleUrl: string, timeoutMs: number, cause: unknown): GlobalProbeError {
  const details = isRecord(cause) ? cause : {};
  if (details['code'] === 'ETIMEDOUT') {
    return new GlobalProbeError(
      `cannot probe ${moduleUrl}: no result within ${String(timeoutMs)} ms`,
      {
        cause,
      },
    );
  }
  return new GlobalProbeError(`cannot probe ${moduleUrl}\n${String(details['stderr'])}`, { cause });
}

function runProbe(moduleUrl: string, timeoutMs: number): string {
  try {
    return execFileSync(
      process.execPath,
      [`--conditions=${SOURCE_CONDITION}`, import.meta.filename, moduleUrl],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
      },
    );
  } catch (error) {
    throw probeFailure(moduleUrl, timeoutMs, error);
  }
}

function isLines(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((line) => typeof line === 'string');
}

function parseLines(moduleUrl: string, output: string): readonly string[] {
  const message = `cannot probe ${moduleUrl}: bad probe output`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch (error) {
    throw new GlobalProbeError(message, { cause: error });
  }
  if (!isLines(parsed)) throw new GlobalProbeError(message);
  return parsed;
}

/** The changes that importing the module makes, measured in a fresh process. */
export function globalChanges(
  moduleUrl: string,
  options?: GlobalChangesOptions,
): readonly string[] {
  const timeoutMs = probeBound(moduleUrl, options?.timeoutMs ?? PROBE_TIMEOUT_MS);
  return parseLines(moduleUrl, runProbe(moduleUrl, timeoutMs));
}

// The file an export names: the target itself, or the first string under a known condition.
function targetOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  return ENTRY_CONDITIONS.map((condition) => value[condition]).find(
    (target) => typeof target === 'string',
  );
}

// The JavaScript file of one export, or undefined for a data export.
function entryFile(packageName: string, subpath: string, value: unknown): string | undefined {
  const target = targetOf(value);
  if (subpath === MANIFEST_SUBPATH || target?.endsWith('.json') === true) return undefined;
  if (subpath.includes('*')) {
    throw new GlobalProbeError(`${packageName}: export "${subpath}" is a pattern`);
  }
  if (target === undefined) {
    throw new GlobalProbeError(`${packageName}: export "${subpath}" has no JavaScript target`);
  }
  return target;
}

function entriesOfPackage(packagesDir: string, directory: string): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(join(packagesDir, directory, 'package.json'), 'utf8'),
  );
  const exported = isRecord(manifest) ? manifest['exports'] : undefined;
  if (!isRecord(exported)) throw new GlobalProbeError(`${directory}: no exports map`);
  return Object.entries(exported).flatMap(([subpath, value]) => {
    const file = entryFile(directory, subpath, value);
    return file === undefined ? [] : [pathToFileURL(join(packagesDir, directory, file)).href];
  });
}

/** The file URL of every JavaScript export of every package under the directory, sorted. */
export function packageEntries(packagesDir: string): readonly string[] {
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => entriesOfPackage(packagesDir, entry.name))
    .toSorted();
}

// Runs in the child: records the state, imports the module and writes what differs.
async function probe(moduleUrl: string): Promise<void> {
  // A first throw-away snapshot runs lazy getters and starts Node's lazy undici globals.
  snapshotObjects(Array.from(watchedObjects().keys()));
  const labels = watchedObjects();
  const owners = Array.from(labels.keys());
  const before = snapshotObjects(owners);
  await import(moduleUrl);
  const lines = diffSnapshots(before, snapshotObjects(owners), labels);
  // Each element is a string, so no `toJSON` the module added can run.
  let text = '';
  for (let index = 0; index < lines.length; index += 1) {
    text += `${index === 0 ? '' : ','}${stringify(lines[index] ?? '')}`;
  }
  // Exit in the callback: the pipe is flushed first, and a live timer cannot keep the child alive.
  writeOut(`[${text}]`, () => exit(0));
}

if (process.argv[1] === import.meta.filename && process.argv[2] !== undefined) {
  await probe(process.argv[2]);
}
