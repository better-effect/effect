import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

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

/** Identifiers a write to `target` reaches: plain identifiers, roots of member chains, and those inside destructuring patterns. */
export function writtenIdentifiers(target: unknown): readonly NodeRecord[] {
  if (!isRecord(target)) return [];
  switch (target['type']) {
    case 'Identifier':
      return [target];
    case 'MemberExpression': {
      const root = rootIdentifier(target);
      return root === undefined ? [] : [root];
    }
    case 'ObjectPattern':
      return Array.isArray(target['properties'])
        ? (target['properties'] as readonly unknown[]).flatMap(writtenIdentifiers)
        : [];
    case 'ArrayPattern':
      return Array.isArray(target['elements'])
        ? (target['elements'] as readonly unknown[]).flatMap(writtenIdentifiers)
        : [];
    case 'Property':
      return writtenIdentifiers(target['value']);
    case 'AssignmentPattern':
      return writtenIdentifiers(target['left']);
    case 'RestElement':
      return writtenIdentifiers(target['argument']);
    default:
      return [];
  }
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
