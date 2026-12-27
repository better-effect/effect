import { isArray } from '@better-effect/kernel/guards';
import type { ESTree, Node } from '@oxlint/plugins';

/**
 * A syntax tree node, read as a record of unknown properties.
 *
 * @see https://better-effect.dev/api/lint/NodeRecord
 */
export type NodeRecord = Readonly<Record<string, unknown>>;

const RANGE_LENGTH = 2;

const SKIPPED_KEYS: ReadonlySet<string> = new Set([
  'parent',
  'tokens',
  'comments',
  'loc',
  'range',
  'start',
  'end',
]);

// oxlint-disable-next-line local/no-guard-copy -- kit contract: arrays pass here, unlike the shared isRecord
export function isRecord(value: unknown): value is NodeRecord {
  return typeof value === 'object' && value !== null;
}

export function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

export function isNode(value: unknown): value is NodeRecord & { readonly type: string } {
  return isRecord(value) && typeof value['type'] === 'string';
}

export function hasSpan(node: NodeRecord): boolean {
  const range = node['range'];
  if (Array.isArray(range)) {
    return (
      range.length === RANGE_LENGTH && range.every((offset: unknown) => typeof offset === 'number')
    );
  }
  return typeof node['start'] === 'number' && typeof node['end'] === 'number';
}

export function isHostNode(value: unknown): value is ESTree.Node {
  return isNode(value) && hasSpan(value);
}

const EMPTY_RECORD: NodeRecord = Object.freeze({});

function inertNode(): Node {
  const range: [number, number] = [0, 0];
  Object.freeze(range);
  const origin = Object.freeze({ line: 1, column: 0 });
  return { start: 0, end: 0, range, loc: Object.freeze({ start: origin, end: origin }) };
}

export const INERT_NODE: Node = Object.freeze(inertNode());

export function asRecord(node: Node): NodeRecord {
  return isRecord(node) ? node : EMPTY_RECORD;
}

export function asNode(value: NodeRecord): Node {
  return isHostNode(value) ? value : INERT_NODE;
}

export function childNodes(node: NodeRecord): readonly NodeRecord[] {
  return Object.entries(node).flatMap(([key, value]) =>
    SKIPPED_KEYS.has(key) ? [] : nodesIn(value),
  );
}

export function pushChildNodes(stack: NodeRecord[], node: NodeRecord): void {
  for (const child of childNodes(node)) stack.push(child);
}

export function nodesOf(list: unknown): readonly NodeRecord[] {
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

function nodesIn(value: unknown): readonly NodeRecord[] {
  if (isArray(value)) return value.filter(isNode);
  return isNode(value) ? [value] : [];
}

export function parentOf(node: NodeRecord): NodeRecord | undefined {
  const parent = node['parent'];
  return isNode(parent) ? parent : undefined;
}

export function isMemberPropertyName(node: NodeRecord, parent: NodeRecord | undefined): boolean {
  return (
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true
  );
}

export function isPlainPropertyKey(node: NodeRecord, parent: NodeRecord | undefined): boolean {
  return parent?.['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true;
}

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

export function descendantNodes(root: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    found.push(current);
    pushChildNodes(stack, current);
  }
  return found;
}

export function descendantsInOrder(root: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)].toReversed();
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    found.push(current);
    for (const child of [...childNodes(current)].toReversed()) stack.push(child);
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
  return isArray(declarations) ? declarations : [];
}

export function isInside(node: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(node);
  const [outerStart, outerEnd] = rangeOf(outer);
  return outerStart <= start && end <= outerEnd;
}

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

export function rangeOf(node: NodeRecord): readonly [number, number] {
  const range = node['range'];
  if (Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number') {
    return [range[0], range[1]];
  }
  return [Number(node['start']), Number(node['end'])];
}

export function span(node: NodeRecord): [number, number] {
  const [start, end] = rangeOf(node);
  return [start, end];
}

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

export function literalOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'TSAsExpression' || node['type'] === 'TSSatisfiesExpression') {
    return literalOf(node['expression']);
  }
  return stringTextOf(node);
}

export function nameOrValueOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (typeof node['name'] === 'string') return node['name'];
  return typeof node['value'] === 'string' ? node['value'] : undefined;
}

export function keyTextOf(member: NodeRecord): string | undefined {
  const key = member['key'];
  return member['computed'] === true ? stringTextOf(key) : nameOrValueOf(key);
}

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

export function enclosing(
  node: NodeRecord,
  test: (ancestor: NodeRecord) => boolean,
): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined && !test(current)) current = parentOf(current);
  return current;
}

export function programOf(node: NodeRecord): NodeRecord | undefined {
  return node['type'] === 'Program'
    ? node
    : enclosing(node, (ancestor) => ancestor['type'] === 'Program');
}

export function firstOf(list: unknown): unknown {
  return isArray(list) ? list.at(0) : undefined;
}
