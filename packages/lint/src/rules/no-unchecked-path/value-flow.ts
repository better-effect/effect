import { isInside, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf } from '../../kit/node-guards.ts';
import {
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
  readonly seen: Set<NodeRecord>;
}

type Step = (walk: Walk, node: NodeRecord) => string | undefined;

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

const URL_MODULES: ReadonlySet<string> = new Set(['node:url', 'url']);

const URL_CLASS = 'URL';

const URL_GLOBAL: ReadonlySet<string> = new Set([URL_CLASS]);

const GLOBAL_FUNCTIONS: ReadonlySet<string> = new Set([
  'String',
  'decodeURI',
  'decodeURIComponent',
]);

const SCRIPT_ENTRIES: ReadonlySet<string | undefined> = new Set(['0', '1']);

const ARRAY_INDEX = Object.freeze(/^(?:0|[1-9]\d*)$/u);

const ENTRY_METHOD = 'at';

const CLEAN_MEMBER = 'length';

type Keys = readonly (string | undefined)[];

function follow(walk: Walk, node: unknown): string | undefined {
  const target = unwrapped(node);
  if (target === undefined || walk.seen.has(target)) return undefined;
  walk.seen.add(target);
  return userSourceOf(walk.reading, target) ?? STEPS.get(String(target['type']))?.(walk, target);
}

function firstSource(walk: Walk, nodes: readonly unknown[]): string | undefined {
  for (const node of nodes) {
    const source = follow(walk, node);
    if (source !== undefined) return source;
  }
  return undefined;
}

function arrayOf(reading: FileReading, node: unknown): NodeRecord | undefined {
  const seen = new Set<NodeRecord>();
  let target = bare(node);
  while (target?.['type'] === 'Identifier') {
    const constant = constantOf(reading, target);
    if (constant === undefined || seen.has(constant.declarator)) return undefined;
    if (constant.declarator['id'] !== constant.name) return undefined;
    seen.add(constant.declarator);
    target = bare(constant.declarator['init']);
  }
  return target?.['type'] === 'ArrayExpression' ? target : undefined;
}

function elementOf(
  reading: FileReading,
  node: unknown,
  key: string | undefined,
): { readonly element: unknown } | undefined {
  if (key === undefined || !ARRAY_INDEX.test(key)) return undefined;
  const array = arrayOf(reading, node);
  if (array === undefined) return undefined;
  const elements = listOf(array['elements']);
  const index = Number(key);
  const isShifted = elements
    .slice(0, index + 1)
    .some((element) => isRecord(element) && element['type'] === 'SpreadElement');
  return isShifted ? undefined : { element: elements[index] };
}

function isScriptRead(reading: FileReading, vector: unknown, key: string | undefined): boolean {
  return SCRIPT_ENTRIES.has(key) && isArgumentVector(reading, vector);
}

function followPath(walk: Walk, value: unknown, keys: Keys): string | undefined {
  if (keys.length === 0) return follow(walk, value);
  const [key, ...rest] = keys;
  if (keys.includes(CLEAN_MEMBER) || isScriptRead(walk.reading, value, key)) return undefined;
  if (key !== undefined && isRecord(value) && isSourcePart(walk.reading, value, key)) {
    const isScript = key === ARGUMENT_VECTOR && SCRIPT_ENTRIES.has(rest[0]);
    return isScript ? undefined : `${textOf(walk.reading, value)}.${key}`;
  }
  const selected = elementOf(walk.reading, value, key);
  return selected === undefined ? follow(walk, value) : followPath(walk, selected.element, rest);
}

function propertyKeys(pattern: NodeRecord, name: NodeRecord): Keys {
  const property = patternProperty(pattern, name);
  return property === undefined ? [] : [keyName(property), ...keysTo(property['value'], name)];
}

function entryKeys(pattern: NodeRecord, name: NodeRecord): Keys {
  const entries = listOf(pattern['elements']);
  const index = entries.findIndex((entry) => isRecord(entry) && isInside(name, entry));
  const entry = entries[index];
  if (!isRecord(entry) || entry['type'] === 'RestElement') return [];
  return [String(index), ...keysTo(entry, name)];
}

function keysTo(pattern: unknown, name: NodeRecord): Keys {
  if (!isRecord(pattern) || pattern === name) return [];
  if (pattern['type'] === 'ObjectPattern') return propertyKeys(pattern, name);
  if (pattern['type'] === 'ArrayPattern') return entryKeys(pattern, name);
  return keysTo(pattern['left'], name);
}

function followConstant(walk: Walk, { declarator, name }: Constant): string | undefined {
  const declaration = declarator['parent'];
  const loop = isRecord(declaration) ? declaration['parent'] : undefined;
  const isListed =
    isRecord(loop) && loop['type'] === 'ForOfStatement' && loop['left'] === declaration;
  if (isListed) return follow(walk, loop['right']);
  return followPath(walk, declarator['init'], keysTo(declarator['id'], name));
}

function followName(walk: Walk, node: NodeRecord): string | undefined {
  const constant = constantOf(walk.reading, node);
  return constant === undefined ? undefined : followConstant(walk, constant);
}

function followMember(walk: Walk, member: NodeRecord): string | undefined {
  const key = memberName(member);
  const object = member['object'];
  if (key === CLEAN_MEMBER || isScriptRead(walk.reading, object, key)) return undefined;
  const selected = elementOf(walk.reading, object, key);
  return follow(walk, selected === undefined ? object : selected.element);
}

function isModuleFunction(reading: FileReading, callee: NodeRecord): boolean {
  const isMember = callee['type'] === 'MemberExpression';
  const entry = importOf(reading, isMember ? callee['object'] : callee);
  if (entry === undefined) return false;
  const holdsModule = entry.imported === 'default' || entry.imported === '*';
  if (isMember && !holdsModule) return false;
  const name = isMember ? memberName(callee) : entry.imported;
  return name !== undefined && MODULE_FUNCTIONS.get(entry.source)?.has(name) === true;
}

function followMethod(walk: Walk, callee: NodeRecord, call: NodeRecord): string | undefined {
  const [first] = listOf(call['arguments']);
  const isScript =
    memberName(callee) === ENTRY_METHOD &&
    isScriptRead(walk.reading, callee['object'], staticKey(first));
  return isScript ? undefined : follow(walk, callee);
}

function followCall(walk: Walk, call: NodeRecord): string | undefined {
  const callee = bare(call['callee']);
  if (callee === undefined) return undefined;
  const passes =
    isGlobalNamed(walk.reading, callee, GLOBAL_FUNCTIONS) || isModuleFunction(walk.reading, callee);
  if (passes) return firstSource(walk, listOf(call['arguments']));
  return callee['type'] === 'MemberExpression' ? followMethod(walk, callee, call) : undefined;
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

const followArgument: Step = (walk, node) => follow(walk, node['argument']);

const followExpression: Step = (walk, node) => follow(walk, node['expression']);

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
  ['LogicalExpression', (walk, node) => firstSource(walk, [node['left'], node['right']])],
  [
    'ConditionalExpression',
    (walk, node) => firstSource(walk, [node['consequent'], node['alternate']]),
  ],
  ['ArrayExpression', (walk, node) => firstSource(walk, listOf(node['elements']))],
  ['AwaitExpression', followArgument],
  ['SpreadElement', followArgument],
  ['ChainExpression', followExpression],
]);

export function sourceReaching(reading: FileReading, node: NodeRecord): string | undefined {
  return follow({ reading, seen: new Set() }, node);
}
