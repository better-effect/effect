import { isInside, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf } from '../../kit/node-guards.ts';
import {
  aliasOf,
  ARGUMENT_VECTOR,
  argumentIndex,
  arrayLengthOf,
  bare,
  constantOf,
  elementOf,
  importOf,
  indexKey,
  isArgumentVector,
  isGlobalNamed,
  isIndex,
  isRequestPart,
  isSourcePart,
  isURLClass,
  keyName,
  memberName,
  MODULE_HOLDERS,
  patternProperty,
  propertyOf,
  possibleArrayElementsAt,
  possibleArrayElementsOf,
  textOf,
  userSourceOf,
} from './user-sources.ts';
import type { Constant, FileReading } from './user-sources.ts';

interface Walk {
  readonly reading: FileReading;
  readonly visited: Map<NodeRecord, Set<string>>;
  readonly active: Set<NodeRecord>;
}

interface Span {
  readonly from: number;
  readonly to: number;
}

type Selector = string | Span | undefined;

type Keys = readonly Selector[];

type Step = (walk: Walk, node: NodeRecord, keys: Keys) => string | undefined;

interface Fallback {
  readonly depth: number;
  readonly value: unknown;
}

interface Binding {
  readonly keys: Keys;
  readonly fallbacks: readonly Fallback[];
}

const NO_KEYS: Keys = Object.freeze([]);

const UNCHANGED: Binding = Object.freeze({ keys: NO_KEYS, fallbacks: Object.freeze([]) });

const PATH_FUNCTIONS: ReadonlySet<string> = new Set([
  'join',
  'resolve',
  'normalize',
  'relative',
  'dirname',
  'basename',
  'format',
  'toNamespacedPath',
]);

const URL_FUNCTIONS: ReadonlySet<string> = new Set(['fileURLToPath', 'pathToFileURL']);

const MODULE_FUNCTIONS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['node:path', PATH_FUNCTIONS],
  ['path', PATH_FUNCTIONS],
  ['node:url', URL_FUNCTIONS],
  ['url', URL_FUNCTIONS],
]);

const PATH_MODULES: ReadonlySet<string> = new Set(['node:path', 'path']);

const PLATFORM_PATHS: ReadonlySet<string> = new Set(['posix', 'win32']);

const GLOBAL_FUNCTIONS: ReadonlySet<string> = new Set([
  'String',
  'decodeURI',
  'decodeURIComponent',
]);

const SCRIPT_END = 2;

const ENTRY_METHOD = 'at';

const SLICE_METHOD = 'slice';

const CLEAN_MEMBER = 'length';

function isSpan(key: Selector): key is Span {
  return typeof key === 'object';
}

function isScriptSelection(keys: Keys): boolean {
  let start = 0;
  let end = Number.POSITIVE_INFINITY;
  let at = 0;
  let key = keys[at];
  while (isSpan(key)) {
    if (key.from < 0 || key.to < 0) return false;
    end = Math.min(end, start + key.to);
    start += key.from;
    at += 1;
    key = keys[at];
  }
  if (end <= SCRIPT_END) return true;
  if (!isIndex(key) || Number(key) < 0) return false;
  const position = start + Number(key);
  return position < SCRIPT_END || position >= end;
}

function isScriptRead(reading: FileReading, node: NodeRecord, keys: Keys): boolean {
  const [key, ...rest] = keys;
  if (key === ARGUMENT_VECTOR) {
    return isScriptSelection(rest) && isSourcePart(reading, node, key);
  }
  return isScriptSelection(keys) && isArgumentVector(reading, node);
}

function isFirstVisit(walk: Walk, node: NodeRecord, keys: Keys): boolean {
  const selection = JSON.stringify(keys);
  const known = walk.visited.get(node) ?? new Set<string>();
  if (known.has(selection)) return false;
  walk.visited.set(node, known.add(selection));
  return true;
}

function partSourceOf(walk: Walk, node: NodeRecord, [key, next]: Keys): string | undefined {
  const { reading } = walk;
  if (typeof key !== 'string') return undefined;
  if (isSourcePart(reading, node, key)) return `${textOf(reading, node)}.${key}`;
  return typeof next === 'string' && isRequestPart(reading, node, key, next)
    ? `${textOf(reading, node)}.${key}.${next}`
    : undefined;
}

function follow(walk: Walk, node: unknown, keys: Keys = NO_KEYS): string | undefined {
  const target = unwrapped(node);
  if (target === undefined) return undefined;
  if (keys.includes(CLEAN_MEMBER) || isScriptRead(walk.reading, target, keys)) return undefined;
  if (!isFirstVisit(walk, target, keys)) return undefined;
  return (
    userSourceOf(walk.reading, target) ??
    partSourceOf(walk, target, keys) ??
    STEPS.get(String(target['type']))?.(walk, target, keys)
  );
}

function firstSource(
  walk: Walk,
  nodes: readonly unknown[],
  keys: Keys = NO_KEYS,
): string | undefined {
  for (const node of nodes) {
    const source = follow(walk, node, keys);
    if (source !== undefined) return source;
  }
  return undefined;
}

const DEFINED_TYPES: ReadonlySet<string> = new Set([
  'Literal',
  'TemplateLiteral',
  'BinaryExpression',
  'ArrayExpression',
  'ObjectExpression',
]);

function isDefined(reading: FileReading, value: unknown, keys: Keys): boolean {
  let current = value;
  let skipped = 0;
  for (const key of keys) {
    if (isSpan(key)) {
      skipped += key.from;
      continue;
    }
    const position = isIndex(key) ? String(skipped + Number(key)) : key;
    const found = elementOf(reading, current, position) ?? propertyOf(reading, current, position);
    if (found === undefined) return false;
    current = found.element;
    skipped = 0;
  }
  return DEFINED_TYPES.has(String(aliasOf(reading, current)?.['type']));
}

function stepInto(key: Selector, inner: Binding): Binding {
  return {
    keys: [key, ...inner.keys],
    fallbacks: inner.fallbacks.map(({ depth, value }) => ({ depth: depth + 1, value })),
  };
}

function propertyBinding(pattern: NodeRecord, name: NodeRecord): Binding {
  const property = patternProperty(pattern, name);
  return property === undefined
    ? UNCHANGED
    : stepInto(keyName(property), bindingOf(property['value'], name));
}

function entryBinding(pattern: NodeRecord, name: NodeRecord): Binding {
  const entries = listOf(pattern['elements']);
  const index = entries.findIndex((entry) => isRecord(entry) && isInside(name, entry));
  const entry = entries[index];
  if (!isRecord(entry)) return UNCHANGED;
  return entry['type'] === 'RestElement'
    ? stepInto({ from: index, to: Number.POSITIVE_INFINITY }, bindingOf(entry['argument'], name))
    : stepInto(String(index), bindingOf(entry, name));
}

function bindingOf(pattern: unknown, name: NodeRecord): Binding {
  if (!isRecord(pattern) || pattern === name) return UNCHANGED;
  if (pattern['type'] === 'ObjectPattern') return propertyBinding(pattern, name);
  if (pattern['type'] === 'ArrayPattern') return entryBinding(pattern, name);
  const inner = bindingOf(pattern['left'], name);
  if (pattern['type'] !== 'AssignmentPattern') return inner;
  return {
    keys: inner.keys,
    fallbacks: [{ depth: 0, value: pattern['right'] }, ...inner.fallbacks],
  };
}

function followFallbacks(
  walk: Walk,
  init: unknown,
  { keys, fallbacks }: Binding,
): string | undefined {
  for (const { depth, value } of fallbacks) {
    if (isDefined(walk.reading, init, keys.slice(0, depth))) continue;
    const source = follow(walk, value, keys.slice(depth));
    if (source !== undefined) return source;
  }
  return undefined;
}

function followConstant(
  walk: Walk,
  { declarator, name }: Constant,
  keys: Keys,
): string | undefined {
  const declaration = declarator['parent'];
  const loop = isRecord(declaration) ? declaration['parent'] : undefined;
  const binding = bindingOf(declarator['id'], name);
  const path = [...binding.keys, ...keys];
  const isListed =
    isRecord(loop) && loop['type'] === 'ForOfStatement' && loop['left'] === declaration;
  if (isListed) return follow(walk, loop['right'], [undefined, ...path]);
  const init = declarator['init'];
  return (
    follow(walk, init, path) ??
    followFallbacks(walk, init, { keys: path, fallbacks: binding.fallbacks })
  );
}

function followName(walk: Walk, node: NodeRecord, keys: Keys): string | undefined {
  const constant = constantOf(walk.reading, node);
  if (constant === undefined || walk.active.has(constant.name)) return undefined;
  walk.active.add(constant.name);
  const source = followConstant(walk, constant, keys);
  walk.active.delete(constant.name);
  return source;
}

function followMember(walk: Walk, member: NodeRecord, keys: Keys): string | undefined {
  const key =
    member['computed'] === true ? indexKey(walk.reading, member['property']) : memberName(member);
  return follow(walk, member['object'], [key, ...keys]);
}

function followSliced(walk: Walk, array: NodeRecord, keys: Keys): string | undefined {
  const length = arrayLengthOf(walk.reading, array);
  return length === undefined
    ? followUnknownSliced(walk, array, keys)
    : followKnownSliced(walk, array, keys, length);
}

function followUnknownSliced(walk: Walk, array: NodeRecord, keys: Keys): string | undefined {
  let offset = 0;
  let limit = Number.POSITIVE_INFINITY;
  let at = 0;
  let key = keys[at];
  while (isSpan(key)) {
    if (key.from < 0 || key.to < 0)
      return firstSource(walk, possibleArrayElementsOf(walk.reading, array));
    offset += key.from;
    limit = Math.min(limit, offset + key.to - key.from);
    at += 1;
    key = keys[at];
  }
  return followUnknownSelection(walk, array, key, offset, limit, keys.slice(at + 1));
}

function followUnknownSelection(
  walk: Walk,
  array: NodeRecord,
  key: Selector,
  offset: number,
  limit: number,
  rest: Keys,
): string | undefined {
  if (isIndex(key) && Number(key) >= 0 && Number(key) < limit - offset) {
    return firstSource(
      walk,
      possibleArrayElementsAt(walk.reading, array, offset + Number(key)),
      rest,
    );
  }
  if (key !== undefined) return undefined;
  return firstSource(walk, possibleArrayElementsOf(walk.reading, array), rest);
}

function followKnownSliced(
  walk: Walk,
  array: NodeRecord,
  keys: Keys,
  length: number,
): string | undefined {
  let start = 0;
  let end = length;
  let at = 0;
  let key = keys[at];
  while (isSpan(key)) {
    const window = sliceWindow(start, end, key);
    start = window.start;
    end = window.end;
    at += 1;
    key = keys[at];
  }
  return followKnownSelection(walk, array, key, start, end, keys.slice(at + 1));
}

function sliceWindow(start: number, end: number, span: Span): { start: number; end: number } {
  const length = end - start;
  const from = span.from < 0 ? Math.max(length + span.from, 0) : Math.min(span.from, length);
  const to = span.to < 0 ? Math.max(length + span.to, 0) : Math.min(span.to, length);
  const nextStart = start + from;
  return { start: nextStart, end: Math.max(nextStart, nextStart + to - from) };
}

function followKnownSelection(
  walk: Walk,
  array: NodeRecord,
  key: Selector,
  start: number,
  end: number,
  rest: Keys,
): string | undefined {
  const selectedLength = end - start;
  if (isIndex(key)) {
    const position = Number(key);
    const index = position < 0 ? selectedLength + position : position;
    return index < 0 || index >= selectedLength
      ? undefined
      : follow(walk, elementOf(walk.reading, array, String(start + index))?.element, rest);
  }
  if (key !== undefined) return undefined;
  for (let index = start; index < end; index += 1) {
    const source = follow(walk, elementOf(walk.reading, array, String(index))?.element, rest);
    if (source !== undefined) return source;
  }
  return undefined;
}

function followArray(walk: Walk, array: NodeRecord, keys: Keys): string | undefined {
  const [key, ...rest] = keys;
  if (isSpan(key)) return followSliced(walk, array, keys);
  const selected = elementOf(walk.reading, array, key);
  if (selected !== undefined) return follow(walk, selected.element, rest);
  const isAnyEntry = key === undefined || isIndex(key);
  return firstSource(
    walk,
    isIndex(key) && Number(key) >= 0
      ? possibleArrayElementsAt(walk.reading, array, Number(key))
      : possibleArrayElementsOf(walk.reading, array),
    isAnyEntry ? rest : NO_KEYS,
  );
}

function holderImport(reading: FileReading, node: unknown): ImportedName | undefined {
  const target = bare(node);
  if (target?.['type'] === 'MemberExpression') {
    if (!PLATFORM_PATHS.has(memberName(target) ?? '')) return undefined;
    const outer = holderImport(reading, target['object']);
    return outer !== undefined && PATH_MODULES.has(outer.source) ? outer : undefined;
  }
  const entry = importOf(reading, target);
  const isPlatform =
    entry !== undefined && PATH_MODULES.has(entry.source) && PLATFORM_PATHS.has(entry.imported);
  return isPlatform ? { ...entry, imported: 'default' } : entry;
}

function isModuleFunction(reading: FileReading, callee: NodeRecord): boolean {
  const isMember = callee['type'] === 'MemberExpression';
  const entry = isMember ? holderImport(reading, callee['object']) : importOf(reading, callee);
  if (entry === undefined) return false;
  if (isMember && !MODULE_HOLDERS.has(entry.imported)) return false;
  const name = isMember ? memberName(callee) : entry.imported;
  return name !== undefined && MODULE_FUNCTIONS.get(entry.source)?.has(name) === true;
}

function boundOf(reading: FileReading, node: unknown, omitted: number): number | undefined {
  if (node === undefined) return omitted;
  const index = argumentIndex(reading, node);
  return isIndex(index) ? Number(index) : undefined;
}

function selectionOf(reading: FileReading, call: NodeRecord, keys: Keys): Keys {
  const callee = bare(call['callee']);
  const method = callee === undefined ? undefined : memberName(callee);
  const [first, second] = listOf(call['arguments']);
  if (method === ENTRY_METHOD) return [argumentIndex(reading, first), ...keys];
  if (method !== SLICE_METHOD) return NO_KEYS;
  const from = boundOf(reading, first, 0);
  const to = boundOf(reading, second, Number.POSITIVE_INFINITY);
  return from === undefined || to === undefined ? NO_KEYS : [{ from, to }, ...keys];
}

function followCall(walk: Walk, call: NodeRecord, keys: Keys): string | undefined {
  const callee = bare(call['callee']);
  if (callee === undefined) return undefined;
  const passes =
    isGlobalNamed(walk.reading, callee, GLOBAL_FUNCTIONS) || isModuleFunction(walk.reading, callee);
  if (passes) return firstSource(walk, listOf(call['arguments']));
  if (callee['type'] !== 'MemberExpression') return undefined;
  return (
    userSourceOf(walk.reading, callee) ??
    follow(walk, callee['object'], selectionOf(walk.reading, call, keys))
  );
}

function followNew(walk: Walk, node: NodeRecord): string | undefined {
  return isURLClass(walk.reading, node['callee'])
    ? firstSource(walk, listOf(node['arguments']))
    : undefined;
}

const followArgument: Step = (walk, node, keys) => follow(walk, node['argument'], keys);

const followExpression: Step = (walk, node, keys) => follow(walk, node['expression'], keys);

const followSpread: Step = (walk, node, keys) =>
  follow(walk, node['argument'], keys.length === 0 ? NO_KEYS : [undefined, ...keys]);

const STEPS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ['Identifier', followName],
  ['MemberExpression', followMember],
  ['CallExpression', followCall],
  ['NewExpression', followNew],
  ['TemplateLiteral', (walk, node) => firstSource(walk, listOf(node['expressions']))],
  [
    'BinaryExpression',
    (walk, node) =>
      node['operator'] === '+' ? firstSource(walk, [node['left'], node['right']]) : undefined,
  ],
  [
    'LogicalExpression',
    (walk, node, keys) => firstSource(walk, [node['left'], node['right']], keys),
  ],
  [
    'ConditionalExpression',
    (walk, node, keys) => firstSource(walk, [node['consequent'], node['alternate']], keys),
  ],
  ['ArrayExpression', followArray],
  ['AwaitExpression', followArgument],
  ['SpreadElement', followSpread],
  ['ChainExpression', followExpression],
]);

export function sourceReaching(reading: FileReading, node: NodeRecord): string | undefined {
  return follow({ reading, visited: new Map(), active: new Set() }, node);
}
