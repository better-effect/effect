import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type PropertyState = PropertyDescriptor & { readonly current?: unknown };

export interface OwnerState {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyState>;
}

export type Snapshot = ReadonlyMap<object, OwnerState>;

export type WatchedObjects = ReadonlyMap<object, string>;

export interface GlobalChangesOptions {
  readonly timeoutMs?: number;
  readonly conditions?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface PackageEntriesOptions {
  readonly published?: boolean;
}

type ProbeSettings = Required<GlobalChangesOptions>;

export class GlobalProbeError extends Error {
  override readonly name = 'GlobalProbeError';
}

export const SOURCE_CONDITION = '@better-effect/source';

export const ENTRY_CONDITIONS: readonly string[] = [SOURCE_CONDITION, 'import', 'default'];

export const PROBE_TIMEOUT_MS = 30_000;

export const PROBE_CONDITIONS: readonly string[] = [SOURCE_CONDITION];

export const FOLLOWED_CONDITIONS: readonly string[] = ['node', 'import', 'default'];

export const IGNORED_CONDITIONS: readonly string[] = [
  SOURCE_CONDITION,
  'development',
  'types',
  'require',
];

export const PLAIN_TARGET: RegExp =
  /^(?!.*\/node_modules(?:\/|$))\.\/[\w@+*-][\w.@+*-]*(?:\/[\w@+*-][\w.@+*-]*)*$/iu;

const MANIFEST_SUBPATH = './package.json';

const COMPARED_FIELDS = [
  'value',
  'get',
  'set',
  'writable',
  'enumerable',
  'configurable',
  'current',
] as const;

type ComparedState = Readonly<Partial<Record<(typeof COMPARED_FIELDS)[number], unknown>>>;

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
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (key !== undefined) store(properties, key, propertyState(owner, key));
  }
  return { prototype: getPrototypeOf(owner), extensible: isExtensible(owner), properties };
}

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

function runProbe(moduleUrl: string, { timeoutMs, conditions, env }: ProbeSettings): string {
  try {
    return execFileSync(
      process.execPath,
      [...conditions.map((name) => `--conditions=${name}`), import.meta.filename, moduleUrl],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        env,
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

export function globalChanges(
  moduleUrl: string,
  options?: GlobalChangesOptions,
): readonly string[] {
  const timeoutMs = probeBound(moduleUrl, options?.timeoutMs ?? PROBE_TIMEOUT_MS);
  const settings: ProbeSettings = {
    timeoutMs,
    conditions: options?.conditions ?? PROBE_CONDITIONS,
    env: options?.env ?? process.env,
  };
  return parseLines(moduleUrl, runProbe(moduleUrl, settings));
}

function targetOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  return ENTRY_CONDITIONS.map((condition) => value[condition]).find(
    (target) => typeof target === 'string',
  );
}

function exportError(packageName: string, subpath: string, problem: string): GlobalProbeError {
  return new GlobalProbeError(`${packageName}: export "${subpath}" ${problem}`);
}

function followedTarget(packageName: string, subpath: string, value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const selected = Object.entries(value).find(
    ([condition]) => !IGNORED_CONDITIONS.includes(condition),
  );
  if (selected === undefined) return undefined;
  const [condition, branch] = selected;
  if (!FOLLOWED_CONDITIONS.includes(condition)) {
    throw exportError(packageName, subpath, `has the unsupported condition "${condition}"`);
  }
  if (typeof branch !== 'string') {
    throw exportError(packageName, subpath, `condition "${condition}" does not name a file`);
  }
  return branch;
}

function publishedTarget(packageName: string, subpath: string, value: unknown): string {
  const target = typeof value === 'string' ? value : followedTarget(packageName, subpath, value);
  if (target?.startsWith('./') !== true) {
    throw exportError(packageName, subpath, 'has no JavaScript target');
  }
  if (!PLAIN_TARGET.test(target)) {
    throw exportError(packageName, subpath, `target "${target}" is not a plain relative path`);
  }
  return target;
}

function scriptFile(
  packageName: string,
  subpath: string,
  target: string | undefined,
): string | undefined {
  if (target?.endsWith('.json') === true) return undefined;
  if (subpath.includes('*')) throw exportError(packageName, subpath, 'is a pattern');
  if (target === undefined) throw exportError(packageName, subpath, 'has no JavaScript target');
  return target;
}

function entryFile(
  packageName: string,
  [subpath, value]: readonly [string, unknown],
  published: boolean,
): string | undefined {
  if (published && !subpath.startsWith('.')) {
    throw exportError(packageName, subpath, 'is not a subpath');
  }
  if (!published && subpath === MANIFEST_SUBPATH) return undefined;
  const target = published ? publishedTarget(packageName, subpath, value) : targetOf(value);
  return scriptFile(packageName, subpath, target);
}

function exportsOf(manifest: unknown, published: boolean): unknown {
  if (!isRecord(manifest)) return undefined;
  const config = manifest['publishConfig'];
  const shipped = published && isRecord(config) ? config['exports'] : undefined;
  return shipped ?? manifest['exports'];
}

function entriesOfPackage(
  packagesDir: string,
  directory: string,
  published: boolean,
): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(join(packagesDir, directory, 'package.json'), 'utf8'),
  );
  const exported = exportsOf(manifest, published);
  if (!isRecord(exported)) throw new GlobalProbeError(`${directory}: no exports map`);
  return Object.entries(exported).flatMap((entry) => {
    const file = entryFile(directory, entry, published);
    return file === undefined ? [] : [pathToFileURL(join(packagesDir, directory, file)).href];
  });
}

export function packageEntries(
  packagesDir: string,
  options?: PackageEntriesOptions,
): readonly string[] {
  const published = options?.published ?? false;
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => entriesOfPackage(packagesDir, entry.name, published))
    .toSorted();
}

async function probe(moduleUrl: string): Promise<void> {
  snapshotObjects(Array.from(watchedObjects().keys()));
  const labels = watchedObjects();
  const owners = Array.from(labels.keys());
  const before = snapshotObjects(owners);
  await import(moduleUrl);
  const lines = diffSnapshots(before, snapshotObjects(owners), labels);
  let text = '';
  for (let index = 0; index < lines.length; index += 1) {
    text += `${index === 0 ? '' : ','}${stringify(lines[index] ?? '')}`;
  }
  writeOut(`[${text}]`, () => exit(0));
}

if (process.argv[1] === import.meta.filename && process.argv[2] !== undefined) {
  await probe(process.argv[2]);
}
