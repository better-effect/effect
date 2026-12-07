import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

export const COLLECTION_CONSTRUCTORS: ReadonlySet<string> = new Set([
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

function rootIdentifier(node: unknown): NodeRecord | undefined {
  let current: unknown = node;
  while (isRecord(current) && current['type'] === 'MemberExpression') current = current['object'];
  return isRecord(current) && current['type'] === 'Identifier' ? current : undefined;
}

const LIST_KEYS: ReadonlyMap<string, string> = new Map([
  ['ObjectPattern', 'properties'],
  ['ArrayPattern', 'elements'],
]);

const WRAPPED_KEYS: ReadonlyMap<string, string> = new Map([
  ['Property', 'value'],
  ['AssignmentPattern', 'left'],
  ['RestElement', 'argument'],
]);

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
