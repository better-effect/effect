import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import {
  BUILT_IN_NAMES,
  builtInReference,
  FREEZE_CALLEE,
  GLOBAL_OBJECT_NAME,
  isGlobalObject,
  unwrap,
} from './module-state-syntax.ts';

export type IdentifierNode = Extract<ESTree.Node, { type: 'Identifier' }>;

export interface ImportedName {
  readonly name: string;
  readonly source: string;
  readonly kind: 'named' | 'default' | 'namespace';
}

interface Value {
  readonly node: ESTree.Node | undefined;
  readonly seen: ReadonlySet<Variable>;
  readonly items?: readonly (readonly Value[])[];
  readonly row?: boolean;
}

interface Lookup {
  readonly values: readonly Value[];
  readonly isOpen: boolean;
  readonly mayFill: boolean;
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

export function keyOf(member: ESTree.MemberExpression): string | undefined {
  const property = bare(member.property);
  if (!member.computed) return property.type === 'Identifier' ? property.name : undefined;
  return property.type === 'Literal' && typeof property.value === 'string'
    ? property.value
    : undefined;
}

function isTypeImport({ node, parent }: Definition): boolean {
  if (node.type === 'ImportSpecifier' && node.importKind === 'type') return true;
  return parent?.type === 'ImportDeclaration' && parent.importKind === 'type';
}

function isValueDefinition(definition: Definition): boolean {
  const kind: string = definition.type;
  return kind !== 'Type' && !isTypeImport(definition);
}

export function definitionOf(variable: Variable | undefined): Definition | undefined {
  return variable?.defs.find((definition) => isValueDefinition(definition));
}

export function variableOf(
  name: string,
  at: ESTree.Node,
  sourceCode: SourceCode,
): Variable | undefined {
  let scope: Scope | null = sourceCode.getScope(at);
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined && (found.defs.length === 0 || definitionOf(found) !== undefined)) {
      return found;
    }
    scope = scope.upper;
  }
  return undefined;
}

export function isUnbound(name: string, at: ESTree.Node, sourceCode: SourceCode): boolean {
  return (variableOf(name, at, sourceCode)?.defs.length ?? 0) === 0;
}

export function importOf(node: IdentifierNode, sourceCode: SourceCode): ImportedName | undefined {
  const definition = definitionOf(variableOf(node.name, node, sourceCode));
  if (definition?.type !== 'ImportBinding') return undefined;
  const { node: specifier, parent: declaration } = definition;
  if (declaration?.type !== 'ImportDeclaration') return undefined;
  const source = declaration.source.value;
  if (specifier.type !== 'ImportSpecifier') {
    return {
      name: node.name,
      source,
      kind: specifier.type === 'ImportNamespaceSpecifier' ? 'namespace' : 'default',
    };
  }
  const { imported } = specifier;
  return {
    name: imported.type === 'Identifier' ? imported.name : imported.value,
    source,
    kind: 'named',
  };
}

export function constDeclarator(
  definition: Definition | undefined,
): ESTree.VariableDeclarator | undefined {
  if (definition?.type !== 'Variable') return undefined;
  const { node, parent } = definition;
  if (parent?.type !== 'VariableDeclaration' || parent.kind !== 'const') return undefined;
  return node.type === 'VariableDeclarator' ? node : undefined;
}

function builtInOwner(node: ESTree.Node, bound: ReadonlySet<string>): string | undefined {
  const target = bare(node);
  if (target.type !== 'MemberExpression') return builtInReference(target, bound);
  if (!isGlobalObject(bare(target.object), bound)) return undefined;
  const key = keyOf(target);
  return key !== undefined && BUILT_IN_NAMES.includes(key) ? key : undefined;
}

function builtInName(callee: ESTree.Node, sourceCode: SourceCode): string {
  const names = [...BUILT_IN_NAMES, GLOBAL_OBJECT_NAME];
  const bound = new Set(names.filter((name) => !isUnbound(name, callee, sourceCode)));
  const direct = builtInOwner(callee, bound);
  if (direct !== undefined) return direct;
  const member = bare(callee);
  if (member.type !== 'MemberExpression') return '';
  const owner = builtInOwner(member.object, bound);
  const key = keyOf(member);
  return owner === undefined || key === undefined ? '' : `${owner}.${key}`;
}

function isImportedConstant(node: ESTree.Node | undefined, sourceCode: SourceCode): boolean {
  if (node?.type !== 'Identifier') return false;
  const definition = definitionOf(variableOf(node.name, node, sourceCode));
  if (definition?.node.type !== 'ImportSpecifier') return false;
  return CONSTANT_NAME.test(importOf(node, sourceCode)?.name ?? '');
}

function propertyKey({
  computed,
  key,
}: Pick<ESTree.ObjectProperty, 'computed' | 'key'>): string | undefined {
  const target = bare(key);
  if (computed)
    return target.type === 'Literal' && typeof target.value === 'string' ? target.value : undefined;
  return target.type === 'Identifier' ? target.name : undefined;
}

function partsOf(
  node: ESTree.ArrayExpression | ESTree.ObjectExpression,
): readonly (ESTree.ArrayExpressionElement | ESTree.ObjectPropertyKind)[] {
  return node.type === 'ArrayExpression' ? node.elements : node.properties;
}

function unknownValue({ node, seen }: Value, sourceCode: SourceCode): Value {
  return { node: isImportedConstant(node, sourceCode) ? node : undefined, seen };
}

function itemValues(
  element: ESTree.ArrayExpressionElement,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  if (element === null) return [{ node: undefined, seen }];
  if (element.type !== 'SpreadElement') return valuesOf({ node: element, seen }, sourceCode);
  return valuesOf({ node: element.argument, seen }, sourceCode).flatMap((list) =>
    contentsOf(list, sourceCode),
  );
}

function spreadLookup(spread: Value, key: string | undefined, sourceCode: SourceCode): Lookup {
  const found = valuesOf(spread, sourceCode).map((owner) => lookupOf(owner, key, sourceCode));
  return {
    values: found.flatMap((lookup) => lookup.values),
    isOpen: found.some((lookup) => lookup.isOpen),
    mayFill: !found.some((lookup) => lookup.isOpen && !lookup.mayFill),
  };
}

function partLookup(
  part: ESTree.ObjectPropertyKind,
  key: string | undefined,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): Lookup {
  if (part.type === 'SpreadElement') {
    return spreadLookup({ node: part.argument, seen }, key, sourceCode);
  }
  const name = propertyKey(part);
  const isUnreadable = name === undefined;
  const values =
    isUnreadable || name === key ? valuesOf({ node: part.value, seen }, sourceCode) : [];
  return { values, isOpen: isUnreadable || name !== key, mayFill: isUnreadable };
}

function objectLookup(
  { properties }: ESTree.ObjectExpression,
  key: string | undefined,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): Lookup {
  const values: Value[] = [];
  let mayFill = false;
  for (const part of properties.toReversed()) {
    const found = partLookup(part, key, seen, sourceCode);
    values.push(...found.values);
    if (!found.isOpen) return { values, isOpen: false, mayFill };
    mayFill ||= found.mayFill;
  }
  return { values, isOpen: true, mayFill };
}

function lookupOf(owner: Value, key: string | undefined, sourceCode: SourceCode): Lookup {
  const { node, seen } = owner;
  if (node?.type === 'ObjectExpression') return objectLookup(node, key, seen, sourceCode);
  if (node?.type === 'ArrayExpression') {
    return { values: contentsOf(owner, sourceCode), isOpen: true, mayFill: false };
  }
  return { values: [unknownValue(owner, sourceCode)], isOpen: true, mayFill: true };
}

function keysOf({ node, seen }: Value, sourceCode: SourceCode): readonly string[] {
  if (node?.type !== 'ObjectExpression') return [];
  const keys = node.properties.flatMap((part) => {
    if (part.type === 'SpreadElement') {
      return valuesOf({ node: part.argument, seen }, sourceCode).flatMap((owner) =>
        keysOf(owner, sourceCode),
      );
    }
    return propertyKey(part) ?? [];
  });
  return [...new Set(keys)];
}

function contentsOf(owner: Value, sourceCode: SourceCode): readonly Value[] {
  const { node, seen } = owner;
  if (node?.type === 'ArrayExpression') {
    return node.elements.flatMap((element) => itemValues(element, seen, sourceCode));
  }
  if (node?.type !== 'ObjectExpression') return [unknownValue(owner, sourceCode)];
  return [undefined, ...keysOf(owner, sourceCode)].flatMap(
    (key) => lookupOf(owner, key, sourceCode).values,
  );
}

function namedValues(owner: Value, key: string, sourceCode: SourceCode): readonly Value[] {
  const { values, isOpen, mayFill } = lookupOf(owner, key, sourceCode);
  return isOpen && !mayFill ? [...values, { node: undefined, seen: owner.seen }] : values;
}

function memberValues(
  owner: Value,
  key: string | undefined,
  sourceCode: SourceCode,
): readonly Value[] {
  const values =
    key !== undefined && owner.node?.type === 'ObjectExpression'
      ? namedValues(owner, key, sourceCode)
      : contentsOf(owner, sourceCode);
  return values.length === 0 ? [{ node: undefined, seen: owner.seen }] : values;
}

function elementValues(owner: Value, index: number, sourceCode: SourceCode): readonly Value[] {
  if (owner.items !== undefined) {
    return owner.items[index] ?? [{ node: undefined, seen: owner.seen }];
  }
  const { node, seen } = owner;
  if (node?.type !== 'ArrayExpression') return memberValues(owner, undefined, sourceCode);
  const elements = expandedElements(node);
  if (elements === undefined) {
    return memberValues(owner, undefined, sourceCode);
  }
  const element = elements[index];
  return element === undefined || element === null
    ? [{ node: undefined, seen }]
    : itemValues(element, seen, sourceCode);
}

function expandedElements(
  node: ESTree.ArrayExpression,
): readonly ESTree.ArrayExpressionElement[] | undefined {
  const elements: ESTree.ArrayExpressionElement[] = [];
  for (const element of node.elements) {
    if (element?.type !== 'SpreadElement') {
      elements.push(element);
      continue;
    }
    const spread = bare(element.argument);
    if (spread.type !== 'ArrayExpression') return undefined;
    const expanded = expandedElements(spread);
    if (expanded === undefined) return undefined;
    elements.push(...expanded);
  }
  return elements;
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
    list.row === true ? [list] : memberValues(list, undefined, sourceCode),
  );
}

function isBoundIn(pattern: ESTree.Node, name: ESTree.Node | undefined): boolean {
  if (pattern === name) return true;
  if (pattern.type === 'AssignmentPattern') return isBoundIn(pattern.left, name);
  if (pattern.type === 'ArrayPattern') {
    return pattern.elements.some((element) => element !== null && isBoundIn(element, name));
  }
  return (
    pattern.type === 'ObjectPattern' &&
    pattern.properties.some((part) => part.type === 'Property' && isBoundIn(part.value, name))
  );
}

function patternValues(
  pattern: ESTree.Node,
  name: ESTree.Node | undefined,
  held: readonly Value[],
  sourceCode: SourceCode,
): readonly Value[] {
  if (pattern === name) return held;
  if (pattern.type === 'AssignmentPattern') {
    return patternValues(pattern.left, name, held, sourceCode);
  }
  if (pattern.type === 'ArrayPattern') {
    const index = pattern.elements.findIndex(
      (element) => element !== null && isBoundIn(element, name),
    );
    const element = pattern.elements[index];
    if (element !== undefined && element !== null) {
      const inner = held.flatMap((owner) => elementValues(owner, index, sourceCode));
      return patternValues(element, name, inner, sourceCode);
    }
  }
  if (pattern.type === 'ObjectPattern') {
    const property = pattern.properties.find(
      (part) => part.type === 'Property' && isBoundIn(part.value, name),
    );
    if (property?.type === 'Property') {
      const key = propertyKey(property);
      const inner = held.flatMap((owner) => memberValues(owner, key, sourceCode));
      return patternValues(property.value, name, inner, sourceCode);
    }
  }
  return [{ node: undefined, seen: new Set() }];
}

function valuesOfName(
  node: IdentifierNode,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  const variable = variableOf(node.name, node, sourceCode);
  const definition = definitionOf(variable);
  const declarator = constDeclarator(definition);
  if (variable === undefined || declarator === undefined || seen.has(variable)) {
    return [{ node, seen }];
  }
  const held = heldValues(declarator, new Set([...seen, variable]), sourceCode);
  const { id } = declarator;
  if (id.type === 'Identifier') return held;
  return patternValues(id, definition?.name, held, sourceCode);
}

function frozenArgument(node: ESTree.Node, sourceCode: SourceCode): ESTree.Node | undefined {
  if (node.type !== 'CallExpression') return undefined;
  const [argument] = node.arguments;
  if (argument === undefined || argument.type === 'SpreadElement') return undefined;
  return builtInName(node.callee, sourceCode) === FREEZE_CALLEE ? argument : undefined;
}

function valuesFromSet(
  node: ESTree.NewExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  const [input] = node.arguments;
  if (input === undefined || input.type === 'SpreadElement') return [{ node: undefined, seen }];
  return valuesOf({ node: input, seen }, sourceCode).flatMap((owner) =>
    owner.node?.type === 'ArrayExpression'
      ? contentsOf(owner, sourceCode).map((value) => ({ ...value, row: true }))
      : [unknownValue(owner, sourceCode)],
  );
}

function objectListingRows(
  owner: Value,
  listing: 'Object.values' | 'Object.entries',
  sourceCode: SourceCode,
): readonly Value[] {
  if (owner.node?.type !== 'ObjectExpression') return [unknownValue(owner, sourceCode)];
  const values = keysOf(owner, sourceCode).flatMap((key) => {
    const value = namedValues(owner, key, sourceCode);
    if (listing === 'Object.values') return value.map((entry) => ({ ...entry, row: true }));
    return [
      {
        node: undefined,
        seen: owner.seen,
        row: true,
        items: [[{ node: undefined, seen: owner.seen }], value],
      },
    ];
  });
  return hasUnknownObjectValue(owner, sourceCode)
    ? [...values, { node: undefined, seen: owner.seen }]
    : values;
}

function valuesFromObjectListing(
  input: ESTree.Node,
  listing: 'Object.values' | 'Object.entries',
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  return valuesOf({ node: input, seen }, sourceCode).flatMap((owner) =>
    objectListingRows(owner, listing, sourceCode),
  );
}

function arrayMethodRows(
  callee: ESTree.MemberExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  const method = keyOf(callee);
  if (method !== 'values' && method !== 'entries') return [];
  return valuesOf({ node: callee.object, seen }, sourceCode).flatMap((owner) => {
    if (owner.node?.type !== 'ArrayExpression') return [unknownValue(owner, sourceCode)];
    const elements = contentsOf(owner, sourceCode);
    if (method === 'values') return elements.map((value) => ({ ...value, row: true }));
    return elements.map((value) => ({
      node: undefined,
      seen: owner.seen,
      row: true,
      items: [[{ node: undefined, seen: owner.seen }], [value]],
    }));
  });
}

function valuesFromCall(
  node: ESTree.CallExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] | undefined {
  const [input] = node.arguments;
  const listing = builtInName(node.callee, sourceCode);
  if (
    input !== undefined &&
    input.type !== 'SpreadElement' &&
    (listing === 'Object.values' || listing === 'Object.entries')
  ) {
    return valuesFromObjectListing(input, listing, seen, sourceCode);
  }
  const callee = bare(node.callee);
  if (callee.type === 'MemberExpression') {
    const rows = arrayMethodRows(callee, seen, sourceCode);
    if (rows.length > 0) return rows;
  }
  return undefined;
}

function valuesFromPossibleCall(
  node: ESTree.Node,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] | undefined {
  return node.type === 'CallExpression' ? valuesFromCall(node, seen, sourceCode) : undefined;
}

function valuesFromConditional(
  node: ESTree.ConditionalExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  return [node.consequent, node.alternate].flatMap((branch) =>
    valuesOf({ node: branch, seen }, sourceCode),
  );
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
  if (target.type === 'AwaitExpression')
    return valuesOf({ node: target.argument, seen }, sourceCode);
  if (target.type === 'ConditionalExpression')
    return valuesFromConditional(target, seen, sourceCode);
  if (target.type === 'NewExpression' && builtInName(target.callee, sourceCode) === 'Set') {
    return valuesFromSet(target, seen, sourceCode);
  }
  const rows = valuesFromPossibleCall(target, seen, sourceCode);
  if (rows !== undefined) return rows;
  const frozen = frozenArgument(target, sourceCode);
  return frozen === undefined
    ? [{ node: target, seen }]
    : valuesOf({ node: frozen, seen }, sourceCode);
}

function hasUnknownObjectValue(owner: Value, sourceCode: SourceCode): boolean {
  if (owner.node?.type !== 'ObjectExpression') return true;
  return owner.node.properties.some((part) => {
    if (part.type !== 'SpreadElement') return propertyKey(part) === undefined;
    return valuesOf({ node: part.argument, seen: owner.seen }, sourceCode).some(
      (spread) => spread.node?.type !== 'ObjectExpression',
    );
  });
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
  return (
    node.type === 'TemplateLiteral' &&
    node.quasis.some((part) => typeof part.value.cooked === 'string' && part.value.cooked !== '')
  );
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
