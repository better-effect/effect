import { identifierName, isInside, isRecord, nodesOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeOf } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { listOf, visibleVariable } from '../../kit/node-guards.ts';
import {
  importOf,
  isArgumentVector,
  isGlobalNamed,
  isSourcePart,
  memberName,
  textOf,
  userSourceOf,
} from './user-sources.ts';
import type { FileReading } from './user-sources.ts';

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

const SCRIPT_ENTRIES: ReadonlySet<unknown> = new Set([0, 1]);

const CLEAN_MEMBER = 'length';

function follow(walk: Walk, node: unknown): string | undefined {
  if (!isRecord(node) || walk.seen.has(node)) return undefined;
  walk.seen.add(node);
  return userSourceOf(walk.reading, node) ?? STEPS.get(String(node['type']))?.(walk, node);
}

function firstSource(walk: Walk, nodes: readonly unknown[]): string | undefined {
  for (const node of nodes) {
    const source = follow(walk, node);
    if (source !== undefined) return source;
  }
  return undefined;
}

function followKey(walk: Walk, declarator: NodeRecord, name: NodeRecord): string | undefined {
  const pattern = declarator['id'];
  const value = declarator['init'];
  const properties = isRecord(pattern) ? nodesOf(pattern['properties']) : [];
  const property = properties.find(
    (entry) => entry['type'] === 'Property' && isInside(name, entry),
  );
  const key = property?.['key'];
  const part = identifierName(key) ?? stringTextOf(key);
  if (part === CLEAN_MEMBER) return undefined;
  if (part === undefined || !isRecord(value) || !isSourcePart(walk.reading, value, part)) {
    return follow(walk, value);
  }
  return `${textOf(walk.reading, value)}.${part}`;
}

function followEntry(walk: Walk, declarator: NodeRecord, name: NodeRecord): string | undefined {
  const pattern = declarator['id'];
  const value = declarator['init'];
  const entries = isRecord(pattern) ? listOf(pattern['elements']) : [];
  const index = entries.findIndex((entry) => isRecord(entry) && isInside(name, entry));
  const entry = entries[index];
  const isScript = SCRIPT_ENTRIES.has(index) && isRecord(entry) && entry['type'] !== 'RestElement';
  return isScript && isArgumentVector(walk.reading, value) ? undefined : follow(walk, value);
}

function followDeclarator(
  walk: Walk,
  declarator: NodeRecord,
  name: NodeRecord,
): string | undefined {
  const pattern = declarator['id'];
  const type = isRecord(pattern) ? pattern['type'] : undefined;
  if (type === 'ObjectPattern') return followKey(walk, declarator, name);
  if (type === 'ArrayPattern') return followEntry(walk, declarator, name);
  return follow(walk, declarator['init']);
}

function followConstant(walk: Walk, declarator: NodeRecord, name: NodeRecord): string | undefined {
  const declaration = declarator['parent'];
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  const loop = declaration['parent'];
  const isListed =
    isRecord(loop) && loop['type'] === 'ForOfStatement' && loop['left'] === declaration;
  return isListed ? follow(walk, loop['right']) : followDeclarator(walk, declarator, name);
}

function followName(walk: Walk, node: NodeRecord): string | undefined {
  const scope = scopeOf(walk.reading.context, node);
  const definitions = visibleVariable(scope, String(node['name']))?.defs ?? [];
  const [definition] = definitions;
  if (definitions.length !== 1 || definition?.type !== 'Variable') return undefined;
  const declarator: unknown = definition.node;
  const name: unknown = definition.name;
  return isRecord(declarator) && isRecord(name)
    ? followConstant(walk, declarator, name)
    : undefined;
}

function isScriptEntry(walk: Walk, member: NodeRecord): boolean {
  const property = member['property'];
  return (
    member['computed'] === true &&
    isRecord(property) &&
    SCRIPT_ENTRIES.has(property['value']) &&
    isArgumentVector(walk.reading, member['object'])
  );
}

function followMember(walk: Walk, member: NodeRecord): string | undefined {
  if (memberName(member) === CLEAN_MEMBER || isScriptEntry(walk, member)) return undefined;
  return follow(walk, member['object']);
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

function followCall(walk: Walk, call: NodeRecord): string | undefined {
  const callee = unwrapped(call['callee']);
  if (callee === undefined) return undefined;
  const passes =
    isGlobalNamed(walk.reading, callee, GLOBAL_FUNCTIONS) || isModuleFunction(walk.reading, callee);
  if (passes) return firstSource(walk, listOf(call['arguments']));
  return callee['type'] === 'MemberExpression' ? follow(walk, callee) : undefined;
}

function isURLClass(reading: FileReading, callee: unknown): boolean {
  if (isGlobalNamed(reading, callee, URL_GLOBAL)) return true;
  const entry = importOf(reading, callee);
  return entry?.imported === URL_CLASS && URL_MODULES.has(entry.source);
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
  ['ParenthesizedExpression', followExpression],
  ['TSAsExpression', followExpression],
  ['TSInstantiationExpression', followExpression],
  ['TSNonNullExpression', followExpression],
  ['TSSatisfiesExpression', followExpression],
  ['TSTypeAssertion', followExpression],
]);

export function sourceReaching(reading: FileReading, node: NodeRecord): string | undefined {
  return follow({ reading, seen: new Set() }, node);
}
