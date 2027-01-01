import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';
import {
  builtInName,
  constDeclarator,
  definitionOf,
  frozenArgument,
  isImportedConstant,
  isPromiseAll,
  isPromiseJoin,
  variableOf,
} from './fixed-list-bindings.ts';
import type { IdentifierNode } from './fixed-list-bindings.ts';
import {
  COLLECTIONS,
  collectionOf,
  entryRow,
  listViewRows,
  SAME_LENGTH_METHODS,
  unknownValue,
} from './fixed-list-rows.ts';
import type { Value } from './fixed-list-rows.ts';
import {
  bare,
  expandedElements,
  isBoundIn,
  isWrittenText,
  keyOf,
  partKey,
  partsOf,
} from './fixed-list-syntax.ts';

interface Lookup {
  readonly values: readonly Value[];
  readonly isOpen: boolean;
  readonly mayFill: boolean;
}

const LISTING_CALLEES: readonly string[] = Object.freeze([
  'Object.entries',
  'Object.keys',
  'Object.values',
]);

function itemValues(
  element: ESTree.ArrayExpressionElement,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  if (element === null) return [{ node: undefined, seen }];
  if (element.type !== 'SpreadElement') return valuesOf({ node: element, seen }, sourceCode);
  return valuesOf({ node: element.argument, seen }, sourceCode).flatMap((list) =>
    listedRows(list, sourceCode),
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
  const name = partKey(part);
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
    return partKey(part) ?? [];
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

function heldValues(
  declarator: ESTree.VariableDeclarator,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] {
  if (declarator.init !== null) return valuesOf({ node: declarator.init, seen }, sourceCode);
  const loop = declarator.parent.parent;
  if (loop?.type !== 'ForOfStatement') return [{ node: undefined, seen }];
  return valuesOf({ node: loop.right, seen }, sourceCode).flatMap((list) =>
    rowsOf(list, sourceCode),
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
      const key = partKey(property);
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

function mapViewRows(
  rows: readonly Value[],
  method: string,
  sourceCode: SourceCode,
): readonly Value[] {
  if (method === 'entries') return rows;
  const index = method === 'keys' ? 0 : 1;
  return rows.flatMap((pair) => elementValues(pair, index, sourceCode));
}

function methodRowsOf(owner: Value, method: string, sourceCode: SourceCode): readonly Value[] {
  const rows =
    owner.node?.type === 'ArrayExpression'
      ? contentsOf(owner, sourceCode)
      : keptRows(owner, sourceCode);
  if (rows === undefined) return [unknownValue(owner, sourceCode)];
  if (method === 'toReversed' || method === 'toSorted') return rows;
  const collection = collectionOf(owner, sourceCode);
  if (collection === 'Map') return mapViewRows(rows, method, sourceCode);
  return listViewRows(owner, rows, method, collection === 'Set');
}

function methodRows(
  callee: ESTree.Node,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] | undefined {
  if (callee.type !== 'MemberExpression') return undefined;
  const method = keyOf(callee) ?? '';
  if (method === 'map' || !SAME_LENGTH_METHODS.includes(method)) return undefined;
  return valuesOf({ node: callee.object, seen }, sourceCode).flatMap((owner) =>
    methodRowsOf(owner, method, sourceCode),
  );
}

function callRows(
  node: ESTree.CallExpression,
  seen: ReadonlySet<Variable>,
  sourceCode: SourceCode,
): readonly Value[] | undefined {
  const [input] = node.arguments;
  const listing = builtInName(node.callee, sourceCode);
  const isObjectRows = listing === 'Object.values' || listing === 'Object.entries';
  if (!isObjectRows && !isPromiseAll(node.callee, sourceCode)) {
    return methodRows(bare(node.callee), seen, sourceCode);
  }
  if (input === undefined || input.type === 'SpreadElement') return undefined;
  return valuesOf({ node: input, seen }, sourceCode).flatMap((owner) => {
    if (!isObjectRows) return listedRows(owner, sourceCode);
    const values = contentsOf(owner, sourceCode);
    if (listing === 'Object.values') return values;
    return values.map((value) => entryRow(owner.seen, [value]));
  });
}

function collectionRows(list: Value, sourceCode: SourceCode): readonly Value[] | undefined {
  const { node, seen } = list;
  if (node?.type !== 'NewExpression' || collectionOf(list, sourceCode) === undefined) {
    return undefined;
  }
  const [input] = node.arguments;
  if (input === undefined || input.type === 'SpreadElement') return undefined;
  return valuesOf({ node: input, seen }, sourceCode).flatMap((owner) =>
    listedRows(owner, sourceCode),
  );
}

function keptRows(list: Value, sourceCode: SourceCode): readonly Value[] | undefined {
  const { node, seen } = list;
  if (node?.type === 'CallExpression') return callRows(node, seen, sourceCode);
  return collectionRows(list, sourceCode);
}

function listedRows(list: Value, sourceCode: SourceCode): readonly Value[] {
  return keptRows(list, sourceCode) ?? contentsOf(list, sourceCode);
}

function rowsOf(list: Value, sourceCode: SourceCode): readonly Value[] {
  const rows = listedRows(list, sourceCode);
  return rows.length === 0 ? [{ node: undefined, seen: list.seen }] : rows;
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
