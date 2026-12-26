import { isInside, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf } from '../../kit/node-guards.ts';
import {
  aliasOf,
  ARGUMENT_VECTOR,
  bare,
  constantOf,
  importOf,
  isArgumentVector,
  isGlobalNamed,
  isSourcePart,
  keyName,
  memberName,
  MODULE_HOLDERS,
  patternProperty,
  staticKey,
  textOf,
  userSourceOf,
} from './user-sources.ts';
import type { Constant, FileReading } from './user-sources.ts';

interface Walk {
  readonly reading: FileReading;
  readonly visited: Map<NodeRecord, Set<string>>;
  readonly active: Set<NodeRecord>;
}

interface Offset {
  readonly from: number;
}

type Selector = string | Offset | undefined;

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

interface Slots {
  readonly items: readonly unknown[];
  readonly isComplete: boolean;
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

const URL_MODULES: ReadonlySet<string> = new Set(['node:url', 'url']);

const URL_CLASS = 'URL';

const URL_GLOBAL: ReadonlySet<string> = new Set([URL_CLASS]);

const GLOBAL_FUNCTIONS: ReadonlySet<string> = new Set([
  'String',
  'decodeURI',
  'decodeURIComponent',
]);

const SCRIPT_ENTRIES: ReadonlySet<Selector> = new Set(['0', '1']);

const INDEX = Object.freeze(/^-?(?:0|[1-9]\d*)$/u);

const ENTRY_METHOD = 'at';

const SLICE_METHOD = 'slice';

const CLEAN_MEMBER = 'length';

function isOffset(key: Selector): key is Offset {
  return typeof key === 'object';
}

function isIndex(key: Selector): key is string {
  return typeof key === 'string' && INDEX.test(key);
}

function joined(first: Selector, rest: Keys): Keys {
  const [second, ...tail] = rest;
  if (!isOffset(first) || first.from < 0) return [first, ...rest];
  if (isOffset(second)) {
    return second.from < 0 ? rest : [{ from: first.from + second.from }, ...tail];
  }
  if (!isIndex(second)) return [first, ...rest];
  return [second.startsWith('-') ? second : String(first.from + Number(second)), ...tail];
}

function composed(keys: Keys): Keys {
  if (keys.length === 0) return keys;
  const [first, ...rest] = keys;
  return joined(first, composed(rest));
}

function isScriptRead(reading: FileReading, node: NodeRecord, [key, next]: Keys): boolean {
  if (SCRIPT_ENTRIES.has(key)) return isArgumentVector(reading, node);
  return key === ARGUMENT_VECTOR && SCRIPT_ENTRIES.has(next) && isSourcePart(reading, node, key);
}

function isFirstVisit(walk: Walk, node: NodeRecord, keys: Keys): boolean {
  const selection = JSON.stringify(keys);
  const known = walk.visited.get(node) ?? new Set<string>();
  if (known.has(selection)) return false;
  walk.visited.set(node, known.add(selection));
  return true;
}

function partSourceOf(reading: FileReading, node: NodeRecord, [key]: Keys): string | undefined {
  return typeof key === 'string' && isSourcePart(reading, node, key)
    ? `${textOf(reading, node)}.${key}`
    : undefined;
}

function follow(walk: Walk, node: unknown, keys: Keys = NO_KEYS): string | undefined {
  const target = unwrapped(node);
  if (target === undefined) return undefined;
  const path = composed(keys);
  if (path.includes(CLEAN_MEMBER) || isScriptRead(walk.reading, target, path)) return undefined;
  if (!isFirstVisit(walk, target, path)) return undefined;
  return (
    userSourceOf(walk.reading, target) ??
    partSourceOf(walk.reading, target, path) ??
    STEPS.get(String(target['type']))?.(walk, target, path)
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

function arrayOf(reading: FileReading, node: unknown): NodeRecord | undefined {
  const target = aliasOf(reading, node);
  return target?.['type'] === 'ArrayExpression' ? target : undefined;
}

function slotsOf(reading: FileReading, array: NodeRecord, seen: Set<NodeRecord>): Slots {
  seen.add(array);
  const items: unknown[] = [];
  for (const element of listOf(array['elements'])) {
    if (!isRecord(element) || element['type'] !== 'SpreadElement') {
      items.push(element);
      continue;
    }
    const inner = arrayOf(reading, element['argument']);
    if (inner === undefined || seen.has(inner)) return { items, isComplete: false };
    const spread = slotsOf(reading, inner, seen);
    items.push(...spread.items);
    if (!spread.isComplete) return { items, isComplete: false };
  }
  seen.delete(array);
  return { items, isComplete: true };
}

function elementOf(
  reading: FileReading,
  node: unknown,
  key: Selector,
): { readonly element: unknown } | undefined {
  if (!isIndex(key)) return undefined;
  const array = arrayOf(reading, node);
  if (array === undefined) return undefined;
  const { items, isComplete } = slotsOf(reading, array, new Set());
  const position = Number(key);
  const isKnown = isComplete || (position >= 0 && position < items.length);
  return isKnown ? { element: items.at(position) } : undefined;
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
  for (const key of composed(keys)) {
    const found = elementOf(reading, current, key);
    if (found === undefined) return false;
    current = found.element;
  }
  return DEFINED_TYPES.has(String(unwrapped(current)?.['type']));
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
    ? stepInto({ from: index }, bindingOf(entry['argument'], name))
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

function indexKey(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'Identifier') return staticKey(target);
  const constant = constantOf(reading, target);
  if (constant === undefined || constant.declarator['id'] !== constant.name) return undefined;
  const value = unwrapped(constant.declarator['init']);
  return typeof value?.['value'] === 'number' ? staticKey(value) : undefined;
}

function argumentIndex(reading: FileReading, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'UnaryExpression' || target['operator'] !== '-') {
    return indexKey(reading, target);
  }
  const size = indexKey(reading, target['argument']);
  return size === undefined ? undefined : `-${size}`;
}

function followMember(walk: Walk, member: NodeRecord, keys: Keys): string | undefined {
  const key =
    member['computed'] === true ? indexKey(walk.reading, member['property']) : memberName(member);
  return follow(walk, member['object'], [key, ...keys]);
}

function followSliced(walk: Walk, array: NodeRecord, keys: Keys): string | undefined {
  const [offset, index, ...rest] = keys;
  const { items, isComplete } = slotsOf(walk.reading, array, new Set());
  if (!isOffset(offset) || !isComplete) return firstSource(walk, listOf(array['elements']));
  const kept = items.slice(offset.from);
  if (isIndex(index)) return follow(walk, kept.at(Number(index)), rest);
  return firstSource(walk, kept, index === undefined ? rest : NO_KEYS);
}

function followArray(walk: Walk, array: NodeRecord, keys: Keys): string | undefined {
  const [key, ...rest] = keys;
  if (isOffset(key)) return followSliced(walk, array, keys);
  const selected = elementOf(walk.reading, array, key);
  if (selected !== undefined) return follow(walk, selected.element, rest);
  const isAnyEntry = key === undefined || isIndex(key);
  return firstSource(walk, listOf(array['elements']), isAnyEntry ? rest : NO_KEYS);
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

function selectionOf(reading: FileReading, call: NodeRecord, keys: Keys): Keys {
  const callee = bare(call['callee']);
  const method = callee === undefined ? undefined : memberName(callee);
  const [first] = listOf(call['arguments']);
  if (method === ENTRY_METHOD) return [argumentIndex(reading, first), ...keys];
  if (method !== SLICE_METHOD) return NO_KEYS;
  const from = first === undefined ? '0' : argumentIndex(reading, first);
  return isIndex(from) ? [{ from: Number(from) }, ...keys] : NO_KEYS;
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

function isURLClass(reading: FileReading, callee: unknown): boolean {
  const target = bare(callee);
  if (isGlobalNamed(reading, target, URL_GLOBAL)) return true;
  if (target?.['type'] !== 'MemberExpression') {
    const named = importOf(reading, target);
    return named?.imported === URL_CLASS && URL_MODULES.has(named.source);
  }
  const holder = importOf(reading, target['object']);
  if (holder === undefined || memberName(target) !== URL_CLASS) return false;
  return MODULE_HOLDERS.has(holder.imported) && URL_MODULES.has(holder.source);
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
