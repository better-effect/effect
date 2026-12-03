import type { Node } from '@oxlint/plugins';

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
  const children: NodeRecord[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (SKIPPED_KEYS.has(key)) continue;
    children.push(...nodesIn(value));
  }
  return children;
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
