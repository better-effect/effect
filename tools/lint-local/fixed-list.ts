import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import {
  BUILT_IN_NAMES,
  builtInCallee,
  FREEZE_CALLEE,
  GLOBAL_OBJECT_NAME,
  keyOf,
  unwrap,
} from './module-state-syntax.ts';

export type IdentifierNode = Extract<ESTree.Node, { type: 'Identifier' }>;

export interface ImportedName {
  readonly name: string;
  readonly source: string;
}

interface Value {
  readonly node: ESTree.Node | undefined;
  readonly seen: ReadonlySet<Variable>;
}

interface Member {
  readonly key: string | undefined;
  readonly value: Value;
}

type Definition = Variable['defs'][number];

const LISTING_CALLEES: readonly string[] = Object.freeze([
  'Object.entries',
  'Object.keys',
  'Object.values',
]);
const COLLECTIONS: readonly string[] = Object.freeze(['Map', 'Set']);
const SAME_LENGTH_METHODS: readonly string[] = Object.freeze([
  'entries',
  'keys',
  'map',
  'toReversed',
  'toSorted',
  'values',
]);
const PROMISE_NAME = 'Promise';
const JOIN_METHODS: readonly string[] = Object.freeze(['all', 'allSettled']);
const CONSTANT_NAME = Object.freeze(/^[A-Z][A-Z\d_]*$/u);

export function bare(node: ESTree.Node): ESTree.Node {
  const inner = unwrap(node);
  return inner.type === 'ChainExpression' || inner.type === 'TSNonNullExpression'
    ? bare(inner.expression)
    : inner;
}

export function variableOf(
  name: string,
  at: ESTree.Node,
  sourceCode: SourceCode,
): Variable | undefined {
  let scope: Scope | null = sourceCode.getScope(at);
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined) return found;
    scope = scope.upper;
  }
  return undefined;
}

export function isUnbound(name: string, at: ESTree.Node, sourceCode: SourceCode): boolean {
  return (variableOf(name, at, sourceCode)?.defs.length ?? 0) === 0;
}

export function importOf(node: IdentifierNode, sourceCode: SourceCode): ImportedName | undefined {
  const definition = variableOf(node.name, node, sourceCode)?.defs[0];
  if (definition?.type !== 'ImportBinding') return undefined;
  const { node: specifier, parent: declaration } = definition;
  if (declaration?.type !== 'ImportDeclaration') return undefined;
  const source = declaration.source.value;
  if (specifier.type !== 'ImportSpecifier') return { name: node.name, source };
  const { imported } = specifier;
  return { name: imported.type === 'Identifier' ? imported.name : imported.value, source };
}

export function constDeclarator(
  definition: Definition | undefined,
): ESTree.VariableDeclarator | undefined {
  if (definition?.type !== 'Variable') return undefined;
  const { node, parent } = definition;
  if (parent?.type !== 'VariableDeclaration' || parent.kind !== 'const') return undefined;
  return node.type === 'VariableDeclarator' ? node : undefined;
}

function builtInName(callee: ESTree.Node, sourceCode: SourceCode): string {
  const names = [...BUILT_IN_NAMES, GLOBAL_OBJECT_NAME];
  const bound = new Set(names.filter((name) => !isUnbound(name, callee, sourceCode)));
  return builtInCallee(callee, bound) ?? '';
}

function isImportedConstant(node: ESTree.Node | undefined, sourceCode: SourceCode): boolean {
  if (node?.type !== 'Identifier') return false;
  const imported = importOf(node, sourceCode);
  return imported !== undefined && CONSTANT_NAME.test(imported.name);
}

function propertyKey(property: ESTree.ObjectProperty | ESTree.BindingProperty): string | undefined {
  const { key } = property;
  if (key.type === 'Literal') return typeof key.value === 'string' ? key.value : undefined;
  return !property.computed && key.type === 'Identifier' ? key.name : undefined;
}

function partsOf(
  node: ESTree.ArrayExpression | ESTree.ObjectExpression,
): readonly (ESTree.ArrayExpressionElement | ESTree.ObjectPropertyKind)[] {
  return node.type === 'ArrayExpression' ? node.elements : node.properties;
}

function memberOf(
  part: ESTree.ArrayExpressionElement | ESTree.ObjectPropertyKind,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Member[] {
  if (part === null) return [];
  if (part.type === 'SpreadElement') {
    return valuesOf({ node: part.argument, seen }, sourceCode).flatMap((value) =>
      membersOf(value, sourceCode),
    );
  }
  return part.type === 'Property'
    ? [{ key: propertyKey(part), value: { node: part.value, seen } }]
    : [{ key: undefined, value: { node: part, seen } }];
}

function membersOf(value: Value, sourceCode: SourceCode): readonly Member[] {
  const { node, seen } = value;
  if (node?.type === 'ArrayExpression' || node?.type === 'ObjectExpression') {
    return partsOf(node).flatMap((part) => memberOf(part, seen, sourceCode));
  }
  const known = isImportedConstant(node, sourceCode) ? node : undefined;
  return [{ key: undefined, value: { node: known, seen } }];
}

function memberValues(
  owner: Value,
  key: string | undefined,
  sourceCode: SourceCode,
): readonly Value[] {
  const members = membersOf(owner, sourceCode);
  const isReadable = key !== undefined && members.every((member) => member.key !== undefined);
  const chosen = isReadable ? members.filter((member) => member.key === key).slice(-1) : members;
  const values = chosen.flatMap((member) => valuesOf(member.value, sourceCode));
  return values.length === 0 ? [{ node: undefined, seen: owner.seen }] : values;
}

function elementValues(owner: Value, index: number, sourceCode: SourceCode): readonly Value[] {
  const { node, seen } = owner;
  if (node?.type !== 'ArrayExpression') return memberValues(owner, undefined, sourceCode);
  const before = node.elements.slice(0, index + 1);
  if (before.some((element) => element?.type === 'SpreadElement')) {
    return memberValues(owner, undefined, sourceCode);
  }
  return valuesOf({ node: node.elements[index] ?? undefined, seen }, sourceCode);
}

function heldValues(
  declarator: ESTree.VariableDeclarator,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  if (declarator.init !== null) return valuesOf({ node: declarator.init, seen }, sourceCode);
  const loop = declarator.parent.parent;
  if (loop?.type !== 'ForOfStatement') return [{ node: undefined, seen }];
  return valuesOf({ node: loop.right, seen }, sourceCode).flatMap((list) =>
    memberValues(list, undefined, sourceCode),
  );
}

function patternValues(
  pattern: ESTree.VariableDeclarator['id'],
  definition: Definition | undefined,
  held: readonly Value[],
  sourceCode: SourceCode,
): readonly Value[] | undefined {
  if (pattern.type === 'ArrayPattern') {
    const index = pattern.elements.findIndex((element) => element === definition?.name);
    if (index === -1) return undefined;
    return held.flatMap((owner) => elementValues(owner, index, sourceCode));
  }
  if (pattern.type !== 'ObjectPattern') return undefined;
  const property = pattern.properties.find(
    (part) => part.type === 'Property' && part.value === definition?.name,
  );
  if (property?.type !== 'Property') return undefined;
  return held.flatMap((owner) => memberValues(owner, propertyKey(property), sourceCode));
}

function valuesOfName(
  node: IdentifierNode,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  const variable = variableOf(node.name, node, sourceCode);
  const definition = variable?.defs[0];
  const declarator = constDeclarator(definition);
  if (variable === undefined || declarator === undefined || seen.has(variable)) {
    return [{ node, seen }];
  }
  const held = heldValues(declarator, new Set([...seen, variable]), sourceCode);
  const { id } = declarator;
  if (id.type === 'Identifier') return held;
  return patternValues(id, definition, held, sourceCode) ?? [{ node: undefined, seen }];
}

function frozenArgument(node: ESTree.Node, sourceCode: SourceCode): ESTree.Node | undefined {
  if (node.type !== 'CallExpression') return undefined;
  const [argument] = node.arguments;
  if (argument === undefined || argument.type === 'SpreadElement') return undefined;
  return builtInName(node.callee, sourceCode) === FREEZE_CALLEE ? argument : undefined;
}

function valuesOf({ node, seen }: Value, sourceCode: SourceCode): readonly Value[] {
  if (node === undefined) return [{ node, seen }];
  const target = bare(node);
  if (target.type === 'Identifier') return valuesOfName(target, seen, sourceCode);
  if (target.type === 'MemberExpression') {
    return valuesOf({ node: target.object, seen }, sourceCode).flatMap((owner) =>
      memberValues(owner, keyOf(target), sourceCode),
    );
  }
  if (target.type === 'AwaitExpression') {
    return valuesOf({ node: target.argument, seen }, sourceCode);
  }
  if (target.type === 'ConditionalExpression') {
    return [target.consequent, target.alternate].flatMap((branch) =>
      valuesOf({ node: branch, seen }, sourceCode),
    );
  }
  const frozen = frozenArgument(target, sourceCode);
  return frozen === undefined
    ? [{ node: target, seen }]
    : valuesOf({ node: frozen, seen }, sourceCode);
}

function firstHasRows(
  args: readonly ESTree.Argument[],
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): boolean {
  const [first] = args;
  return (
    first !== undefined &&
    first.type !== 'SpreadElement' &&
    isFixedValue({ node: first, seen }, sourceCode)
  );
}

function isPromiseJoin(callee: ESTree.Node, sourceCode: SourceCode): boolean {
  const member = bare(callee);
  if (member.type !== 'MemberExpression') return false;
  if (!JOIN_METHODS.includes(keyOf(member) ?? '')) return false;
  const owner = bare(member.object);
  return (
    owner.type === 'Identifier' &&
    owner.name === PROMISE_NAME &&
    isUnbound(owner.name, owner, sourceCode)
  );
}

function callHasRows(
  node: ESTree.CallExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): boolean {
  const isListing = LISTING_CALLEES.includes(builtInName(node.callee, sourceCode));
  if (isListing || isPromiseJoin(node.callee, sourceCode)) {
    return firstHasRows(node.arguments, seen, sourceCode);
  }
  const callee = bare(node.callee);
  if (callee.type !== 'MemberExpression') return false;
  if (!SAME_LENGTH_METHODS.includes(keyOf(callee) ?? '')) return false;
  return valuesOf({ node: callee.object, seen }, sourceCode).every(
    (owner) => owner.node?.type !== 'ObjectExpression' && hasRows(owner, sourceCode),
  );
}

function isWrittenText(node: ESTree.Node): boolean {
  if (node.type === 'Literal') return typeof node.value === 'string' && node.value !== '';
  return node.type === 'TemplateLiteral' && node.quasis.some((part) => part.value.raw !== '');
}

function hasRows({ node, seen }: Value, sourceCode: SourceCode): boolean {
  if (node === undefined) return false;
  if (node.type === 'ArrayExpression' || node.type === 'ObjectExpression') {
    return partsOf(node).some(
      (part) =>
        part !== null &&
        (part.type !== 'SpreadElement' || isFixedValue({ node: part.argument, seen }, sourceCode)),
    );
  }
  if (node.type === 'NewExpression') {
    return (
      COLLECTIONS.includes(builtInName(node.callee, sourceCode)) &&
      firstHasRows(node.arguments, seen, sourceCode)
    );
  }
  if (node.type === 'CallExpression') return callHasRows(node, seen, sourceCode);
  return isWrittenText(node) || isImportedConstant(node, sourceCode);
}

function isFixedValue(value: Value, sourceCode: SourceCode): boolean {
  return valuesOf(value, sourceCode).every((held) => hasRows(held, sourceCode));
}

export function isFixedList(node: ESTree.Node, sourceCode: SourceCode): boolean {
  return isFixedValue({ node, seen: new Set() }, sourceCode);
}
