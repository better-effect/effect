import { asNode, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { writtenApartFromDeclaration } from '../../kit/core-callee.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { resolvedCallMember } from './gate-bindings.ts';
import type { GateBindings, GateEnv } from './gate-bindings.ts';

export const OUTSIDE = 'it is used outside a supported guard';
export const COUNT = 'a permit count is not a positive whole number literal';
export const ABOVE = 'a guard asks for more permits than the capacity';
export const MIXED = 'different permit counts can change waiter order';
export const WORK = 'the guarded work is not one plain name';
export const REASSIGNED = 'the guarded work is a variable that is assigned again';
export const STRAY = 'the call that makes it cannot be followed';
export const HIDES_SIGNAL = 'the constructor could hide the signal';
export const NEEDS_USE = 'the maker needs the awaited use of an op body';
export const NESTED = 'a use is nested in its initializer';
const MAKERS: ReadonlySet<string> = new Set([
  'Semaphore.makeUnsafe',
  'Semaphore.make',
  'Effect.makeSemaphore',
]);
export const GUARDS: ReadonlySet<string> = new Set([
  'Semaphore.withPermit',
  'Semaphore.withPermits',
]);
const WRAPPERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSTypeAssertion',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
]);
const PARENS: ReadonlySet<string> = new Set(['ParenthesizedExpression']);

interface Counted {
  readonly text: string;
  readonly value: number;
}
type Walk = 'maker' | 'object';

const makerKey = (key: string | undefined): boolean => key !== undefined && MAKERS.has(key);
export const effectfulKey = (key: string | undefined): boolean =>
  key === 'Semaphore.make' || key === 'Effect.makeSemaphore';

function peel(node: NodeRecord, wrappers: ReadonlySet<string>): NodeRecord {
  let current = node;
  while (wrappers.has(String(current['type'])) && isRecord(current['expression'])) {
    current = current['expression'];
  }
  return current;
}

export const unwrapParens = (node: NodeRecord): NodeRecord => peel(node, PARENS);
const unwrapValue = (node: NodeRecord): NodeRecord => peel(node, WRAPPERS);

export function plainName(node: NodeRecord | undefined): string | undefined {
  if (node === undefined) return undefined;
  const value = unwrapParens(node);
  return value['type'] === 'Identifier' && typeof value['name'] === 'string'
    ? value['name']
    : undefined;
}

export function literalMethod(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] !== true) {
    return typeof property['name'] === 'string' ? property['name'] : undefined;
  }
  return property['type'] === 'Literal' && typeof property['value'] === 'string'
    ? property['value']
    : undefined;
}

export function fullKey(env: GateEnv, call: NodeRecord): string | undefined {
  const resolved = resolvedCallMember(call, env.bindings);
  return resolved === undefined
    ? parenthesizedKey(env, call)
    : `${resolved.module}.${resolved.member}`;
}

function literalMember(
  callee: unknown,
): { readonly property: string; readonly object: NodeRecord } | undefined {
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] !== true) {
    return undefined;
  }
  const property = callee['property'];
  const object = callee['object'];
  if (!isRecord(property) || property['type'] !== 'Literal' || !isRecord(object)) return undefined;
  const text = property['value'];
  return typeof text === 'string' ? { property: text, object } : undefined;
}

function importedModule(env: GateEnv, object: NodeRecord): string | undefined {
  const inner = unwrapParens(object);
  if (inner['type'] !== 'Identifier' || typeof inner['name'] !== 'string') return undefined;
  const variable = visibleVariable(scopeAt(env.sourceCode, inner), inner['name']);
  const imported = variable?.defs.some((definition) => definition.type === 'ImportBinding');
  if (imported !== true) return undefined;
  const binding = env.bindings.get(inner['name']);
  return binding === undefined || binding.module === '*' ? undefined : binding.module;
}

function parenthesizedKey(env: GateEnv, call: NodeRecord): string | undefined {
  const member = literalMember(call['callee']);
  if (member === undefined || member.object['type'] !== 'ParenthesizedExpression') return undefined;
  const moduleName = importedModule(env, member.object);
  return moduleName === undefined ? undefined : `${moduleName}.${member.property}`;
}

export function isSemaphoreMaker(call: NodeRecord, bindings: GateBindings): boolean {
  const resolved = resolvedCallMember(call, bindings);
  return makerKey(resolved === undefined ? undefined : `${resolved.module}.${resolved.member}`);
}

export const isMaker = (env: GateEnv, call: NodeRecord): boolean => makerKey(fullKey(env, call));

function declaratorInit(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node.type !== 'VariableDeclarator' || !isRecord(node.init)) {
    return undefined;
  }
  return node.init;
}

function assignedValue(reference: {
  isWrite(): boolean;
  readonly identifier: unknown;
}): NodeRecord | undefined {
  if (!reference.isWrite() || !isRecord(reference.identifier)) return undefined;
  const assignment = parentOf(reference.identifier);
  if (
    assignment?.['type'] !== 'AssignmentExpression' ||
    assignment['left'] !== reference.identifier ||
    !isRecord(assignment['right'])
  ) {
    return undefined;
  }
  return assignment['right'];
}

function boundValues(env: GateEnv, identifier: NodeRecord): readonly NodeRecord[] {
  const name = identifier['name'];
  if (typeof name !== 'string') return [];
  const variable = visibleVariable(scopeAt(env.sourceCode, identifier), name);
  if (variable === undefined) return [];
  const values: NodeRecord[] = [];
  for (const definition of variable.defs) {
    const init = declaratorInit(definition.node);
    if (init !== undefined) values.push(init);
  }
  for (const reference of variable.references) {
    const value = assignedValue(reference);
    if (value !== undefined) values.push(value);
  }
  return values;
}

function eitherSide(value: NodeRecord): readonly [NodeRecord, NodeRecord] | undefined {
  if (value['type'] !== 'ConditionalExpression' && value['type'] !== 'LogicalExpression') {
    return undefined;
  }
  const left = value['type'] === 'ConditionalExpression' ? value['consequent'] : value['left'];
  const right = value['type'] === 'ConditionalExpression' ? value['alternate'] : value['right'];
  return isRecord(left) && isRecord(right) ? [left, right] : undefined;
}

function passedThrough(value: NodeRecord): NodeRecord | undefined {
  if (value['type'] === 'SequenceExpression') return nodesOf(value['expressions']).at(-1);
  if (value['type'] === 'AwaitExpression' || value['type'] === 'YieldExpression') {
    return isRecord(value['argument']) ? value['argument'] : undefined;
  }
  if (value['type'] !== 'AssignmentExpression') return undefined;
  return isRecord(value['right']) ? value['right'] : undefined;
}

function calledOnce(value: NodeRecord): NodeRecord | undefined {
  if (value['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(value['arguments']);
  const only = args[0];
  if (args.length !== 1 || only === undefined || only['type'] === 'SpreadElement') return undefined;
  return plainName(only) === undefined ? only : undefined;
}

function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  if (property['computed'] === true) {
    return key['type'] === 'Literal' && typeof key['value'] === 'string' ? key['value'] : undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

function propertyChild(property: NodeRecord): NodeRecord | undefined {
  const child = property['type'] === 'Property' ? property['value'] : property['argument'];
  return isRecord(child) ? child : undefined;
}

function walkEach(
  env: GateEnv,
  nodes: readonly NodeRecord[],
  seen: Set<NodeRecord>,
  want: Walk,
): NodeRecord | undefined {
  for (const node of nodes) {
    const found = walk(env, node, seen, want);
    if (found !== undefined) return found;
  }
  return undefined;
}

function objectMaker(
  env: GateEnv,
  value: NodeRecord,
  seen: Set<NodeRecord>,
): NodeRecord | undefined {
  const children = nodesOf(value['properties']).flatMap((property) => {
    const child = propertyChild(property);
    return child === undefined ? [] : [child];
  });
  return walkEach(env, children, seen, 'maker');
}

function makerHold(
  env: GateEnv,
  value: NodeRecord,
  seen: Set<NodeRecord>,
): { readonly done: boolean; readonly found: NodeRecord | undefined } {
  if (value['type'] === 'CallExpression') {
    return isMaker(env, value) ? { done: true, found: value } : { done: false, found: undefined };
  }
  if (value['type'] === 'ObjectExpression') {
    return { done: true, found: objectMaker(env, value, seen) };
  }
  if (value['type'] === 'MemberExpression') {
    return { done: true, found: memberHolds(env, value, seen) };
  }
  return { done: false, found: undefined };
}

function steppedValue(value: NodeRecord): NodeRecord | undefined {
  if (
    value['type'] === 'SequenceExpression' ||
    value['type'] === 'AwaitExpression' ||
    value['type'] === 'YieldExpression' ||
    value['type'] === 'AssignmentExpression'
  ) {
    return passedThrough(value);
  }
  return calledOnce(value);
}

function walk(
  env: GateEnv,
  node: NodeRecord,
  seen: Set<NodeRecord>,
  want: Walk,
): NodeRecord | undefined {
  const value = unwrapValue(node);
  if (seen.has(value)) return undefined;
  if (want === 'object' && value['type'] === 'ObjectExpression') return value;
  seen.add(value);
  if (want === 'maker') {
    const owned = makerHold(env, value, seen);
    if (owned.done) return owned.found;
  }
  if (value['type'] === 'Identifier') return walkEach(env, boundValues(env, value), seen, want);
  const pair = eitherSide(value);
  if (pair !== undefined) return walkEach(env, pair, seen, want);
  const next = steppedValue(value);
  return next === undefined ? undefined : walk(env, next, seen, want);
}

function memberHolds(
  env: GateEnv,
  member: NodeRecord,
  seen: Set<NodeRecord>,
): NodeRecord | undefined {
  const name = literalMethod(member);
  const object = member['object'];
  if (name === undefined || !isRecord(object)) return undefined;
  const holder = walk(env, object, seen, 'object');
  if (holder === undefined) return undefined;
  for (const property of nodesOf(holder['properties'])) {
    if (
      property['type'] !== 'Property' ||
      propertyName(property) !== name ||
      !isRecord(property['value'])
    ) {
      continue;
    }
    const found = walk(env, property['value'], seen, 'maker');
    if (found !== undefined) return found;
  }
  return undefined;
}

export function makerIn(
  env: GateEnv,
  node: NodeRecord,
  seen: Set<NodeRecord>,
): NodeRecord | undefined {
  return walk(env, node, seen, 'maker');
}

export function isRewritten(env: GateEnv, node: NodeRecord): boolean {
  if (node['type'] !== 'Identifier' || typeof node['name'] !== 'string') return false;
  const variable = visibleVariable(scopeAt(env.sourceCode, node), node['name']);
  if (variable === undefined) return false;
  const declaredVar = variable.defs.some(
    (definition) => isRecord(definition.parent) && definition.parent.kind === 'var',
  );
  return declaredVar || writtenApartFromDeclaration(variable);
}

export function hidesSignal(env: GateEnv, site: NodeRecord): boolean {
  let scope = scopeAt(env.sourceCode, site);
  while (scope !== null) {
    if (isGeneratorBoundary(scope.block, env)) return false;
    if (scope.set.has('signal')) return true;
    scope = scope.upper;
  }
  return false;
}

function isEffectMember(node: NodeRecord, env: GateEnv, members: readonly string[]): boolean {
  const resolved = resolveEffectMember(asNode(node), env.bindings);
  return resolved?.module === 'Effect' && members.includes(resolved.member);
}

function generatorFn(block: unknown): NodeRecord | undefined {
  if (!isRecord(block) || block['type'] !== 'FunctionExpression' || block['generator'] !== true) {
    return undefined;
  }
  return block;
}

function callCallee(owner: NodeRecord | undefined): NodeRecord | undefined {
  if (owner?.['type'] !== 'CallExpression' || !isRecord(owner['callee'])) return undefined;
  return owner['callee'];
}

function isGeneratorBoundary(block: unknown, env: GateEnv): boolean {
  const fn = generatorFn(block);
  if (fn === undefined) return false;
  const callee = callCallee(parentOf(fn));
  if (callee === undefined) return false;
  if (isEffectMember(callee, env, ['gen', 'fn'])) return true;
  const inner = callee['callee'];
  return (
    callee['type'] === 'CallExpression' && isRecord(inner) && isEffectMember(inner, env, ['fn'])
  );
}

export function positiveLiteral(env: GateEnv, node: NodeRecord | undefined): Counted | undefined {
  if (node === undefined || node['type'] === 'SpreadElement') return undefined;
  const value = unwrapParens(node);
  if (value['type'] !== 'Literal' || typeof value['value'] !== 'number') return undefined;
  if (!Number.isSafeInteger(value['value']) || value['value'] < 1) return undefined;
  return { text: env.sourceCode.getText(asNode(value)), value: value['value'] };
}

export function capacityOf(env: GateEnv, call: NodeRecord): Counted | undefined {
  const args = nodesOf(call['arguments']);
  return args.length === 1 ? positiveLiteral(env, args[0]) : undefined;
}

export function onlyArgument(call: NodeRecord): NodeRecord | undefined {
  const args = nodesOf(call['arguments']);
  const first = args[0];
  if (args.length !== 1 || first === undefined || first['type'] === 'SpreadElement') {
    return undefined;
  }
  return first;
}

export const isOptional = (node: NodeRecord): boolean =>
  node['optional'] === true || parentOf(node)?.['type'] === 'ChainExpression';

export function climbed(node: NodeRecord): {
  readonly node: NodeRecord;
  readonly parent: NodeRecord | undefined;
} {
  let current = node;
  for (;;) {
    const parent = parentOf(current);
    if (parent?.['type'] === 'ParenthesizedExpression' && parent['expression'] === current) {
      current = parent;
      continue;
    }
    return { node: current, parent };
  }
}
