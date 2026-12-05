import type { ESTree, LineColumn, Node, Range } from '@oxlint/plugins';

/** Loose structural view of an AST node, used by kit helpers that read host-specific fields. */
export type NodeRecord = { readonly [key: string]: unknown };

/** Keys that never lead to child nodes. */
const SKIPPED_KEYS: ReadonlySet<string> = new Set([
  'parent',
  'tokens',
  'comments',
  'loc',
  'range',
  'start',
  'end',
]);

/** True for non-null objects. */
export function isRecord(value: unknown): value is NodeRecord {
  return typeof value === 'object' && value !== null;
}

/** Name of an Identifier node, or undefined for anything else (a name that is not a string included). */
export function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

/** True for objects carrying a string `type`. */
export function isNode(value: unknown): value is NodeRecord & { readonly type: string } {
  return isRecord(value) && typeof value['type'] === 'string';
}

export function isHostNode(value: unknown): value is ESTree.Node {
  throw new Error('not implemented');
}

const ORIGIN_RANGE: Range = [0, 0];
const ORIGIN: LineColumn = Object.freeze({ line: 1, column: 0 });

export const INERT_NODE: Node = Object.freeze({
  start: 0,
  end: 0,
  range: ORIGIN_RANGE,
  loc: Object.freeze({ start: ORIGIN, end: ORIGIN }),
});

/** Views a node as a record. */
export function asRecord(node: Node): NodeRecord {
  return node as unknown as NodeRecord;
}

/** Casts a record back to a node. */
export function asNode(value: NodeRecord): Node {
  return value as unknown as Node;
}

/** Direct child nodes of `node` (parent pointers and positions excluded). */
export function childNodes(node: NodeRecord): readonly NodeRecord[] {
  return Object.entries(node).flatMap(([key, value]) =>
    SKIPPED_KEYS.has(key) ? [] : nodesIn(value),
  );
}

export function nodesOf(list: unknown): readonly NodeRecord[] {
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

function nodesIn(value: unknown): readonly NodeRecord[] {
  if (Array.isArray(value)) return (value as readonly unknown[]).filter(isNode);
  return isNode(value) ? [value] : [];
}

/** Parent of a node, when the host links parents. */
export function parentOf(node: NodeRecord): NodeRecord | undefined {
  const parent = node['parent'];
  return isNode(parent) ? parent : undefined;
}

/** True when `node` is the property name of the non-computed member read `parent`. */
export function isMemberPropertyName(node: NodeRecord, parent: NodeRecord | undefined): boolean {
  return (
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true
  );
}

/** True when `node` is the written (non-computed) key of the object property `parent`, a shorthand included. */
export function isPlainPropertyKey(node: NodeRecord, parent: NodeRecord | undefined): boolean {
  return parent?.['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true;
}

/** Dotted path of an identifier or of a chain of plain property reads, or undefined for any other value. */
export function entityPath(node: unknown): string | undefined {
  const name = identifierName(node);
  if (name !== undefined) return name;
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const object = entityPath(node['object']);
  const property = identifierName(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

/** Every node below `root`, the root left out. Parent links are not followed and no order is promised. */
export function descendantNodes(root: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    found.push(current);
    for (const child of childNodes(current)) stack.push(child);
  }
  return found;
}

export function descendantsInOrder(root: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)].reverse();
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    found.push(current);
    for (const child of [...childNodes(current)].reverse()) stack.push(child);
  }
  return found;
}

export function variableDeclarationOf(statement: unknown): NodeRecord | undefined {
  if (!isRecord(statement)) return undefined;
  const declaration =
    statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
  return isRecord(declaration) && declaration['type'] === 'VariableDeclaration'
    ? declaration
    : undefined;
}

export function declaratorsOf(statement: unknown): readonly unknown[] {
  const declarations = variableDeclarationOf(statement)?.['declarations'];
  return Array.isArray(declarations) ? (declarations as readonly unknown[]) : [];
}

export function isInside(node: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(node);
  const [outerStart, outerEnd] = rangeOf(outer);
  return outerStart <= start && end <= outerEnd;
}

/** Name a function declaration has, or the name of the variable a function initialises; undefined for any other. */
export function boundNameOf(fn: NodeRecord): string | undefined {
  if (fn['type'] === 'FunctionDeclaration') return identifierName(fn['id']);
  const holder = parentOf(fn);
  return holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
    ? identifierName(holder['id'])
    : undefined;
}

export function droppedValues(expression: NodeRecord): readonly NodeRecord[] {
  switch (expression['type']) {
    case 'ParenthesizedExpression':
      return valuesOf([expression['expression']]);
    case 'LogicalExpression':
      return valuesOf([expression['right']]);
    case 'ConditionalExpression':
      return valuesOf([expression['consequent'], expression['alternate']]);
    case 'SequenceExpression':
      return valuesOf(Array.isArray(expression['expressions']) ? expression['expressions'] : []);
    default:
      return [expression];
  }
}

function valuesOf(parts: readonly unknown[]): readonly NodeRecord[] {
  return parts.filter(isRecord).flatMap(droppedValues);
}

/** `[start, end]` offsets of a node, from `range` or, failing that, `start` / `end`. */
export function rangeOf(node: NodeRecord): readonly [number, number] {
  const range = node['range'];
  if (Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number') {
    return [range[0], range[1]];
  }
  return [Number(node['start']), Number(node['end'])];
}

/** Mutable `[start, end]` of a node, the shape fixers take. */
export function span(node: NodeRecord): [number, number] {
  const [start, end] = rangeOf(node);
  return [start, end];
}

/** Text of a string literal or a substitution-free template literal, or undefined for any other node. */
export function stringTextOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'Literal') {
    return typeof node['value'] === 'string' ? node['value'] : undefined;
  }
  return node['type'] === 'TemplateLiteral' ? templateText(node) : undefined;
}

function templateText(node: NodeRecord): string | undefined {
  const quasis = node['quasis'];
  const expressions = node['expressions'];
  if (!Array.isArray(quasis) || quasis.length !== 1) return undefined;
  if (Array.isArray(expressions) && expressions.length > 0) return undefined;
  const value = isRecord(quasis[0]) ? quasis[0]['value'] : undefined;
  const cooked = isRecord(value) ? value['cooked'] : undefined;
  return typeof cooked === 'string' ? cooked : undefined;
}

/** The string literal an expression stands for, looking through `as const` and `satisfies`. */
export function literalOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'TSAsExpression' || node['type'] === 'TSSatisfiesExpression') {
    return literalOf(node['expression']);
  }
  return stringTextOf(node);
}

/** The string `name` of a node (identifier), else its string `value` (literal), else undefined. */
export function nameOrValueOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (typeof node['name'] === 'string') return node['name'];
  return typeof node['value'] === 'string' ? node['value'] : undefined;
}

/** The identifier a chain starts with (`a.b(c).d` gives `a`), or undefined when it starts with something else. */
export function rootIdentifier(node: unknown): NodeRecord | undefined {
  let current = node;
  while (isRecord(current)) {
    if (current['type'] === 'Identifier') return current;
    if (current['type'] === 'CallExpression') current = current['callee'];
    else if (current['type'] === 'MemberExpression') current = current['object'];
    else return undefined;
  }
  return undefined;
}
