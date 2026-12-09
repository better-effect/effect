import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

/** Constructors whose result is a collection a method call can mutate. */
export const COLLECTION_CONSTRUCTORS: ReadonlySet<string> = new Set([
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

/** Root identifier of a member chain (`a.b[c].d` gives `a`), or the identifier itself. */
function rootIdentifier(node: unknown): NodeRecord | undefined {
  let current: unknown = node;
  while (isRecord(current) && current['type'] === 'MemberExpression') current = current['object'];
  return isRecord(current) && current['type'] === 'Identifier' ? current : undefined;
}

/** Pattern nodes that hold a list of sub-patterns, by the key that holds the list. */
const LIST_KEYS: ReadonlyMap<string, string> = new Map([
  ['ObjectPattern', 'properties'],
  ['ArrayPattern', 'elements'],
]);

/** Pattern nodes that wrap one sub-pattern, by the key that holds it. */
const WRAPPED_KEYS: ReadonlyMap<string, string> = new Map([
  ['Property', 'value'],
  ['AssignmentPattern', 'left'],
  ['RestElement', 'argument'],
]);

/** Identifiers a write to `target` reaches: plain identifiers, roots of member chains, and those inside destructuring patterns. */
export function writtenIdentifiers(target: unknown): readonly NodeRecord[] {
  if (!isRecord(target)) return [];
  const type = String(target['type']);
  if (type === 'Identifier') return [target];
  if (type === 'MemberExpression') {
    const root = rootIdentifier(target);
    return root === undefined ? [] : [root];
  }
  const listKey = LIST_KEYS.get(type);
  if (listKey !== undefined) {
    const list = target[listKey];
    return listOf(list).flatMap(writtenIdentifiers);
  }
  const wrappedKey = WRAPPED_KEYS.get(type);
  return wrappedKey === undefined ? [] : writtenIdentifiers(target[wrappedKey]);
}

/** True when an initialiser is `new Map(...)`-like, an array literal or an object literal. */
export function isCollectionInit(init: unknown): boolean {
  if (!isRecord(init)) return false;
  if (init['type'] === 'ArrayExpression' || init['type'] === 'ObjectExpression') return true;
  if (init['type'] !== 'NewExpression') return false;
  const callee = init['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    COLLECTION_CONSTRUCTORS.has(String(callee['name']))
  );
}
