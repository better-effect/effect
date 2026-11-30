import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** The member name `kind` that a checked outcome is read through. */
export const KIND_MEMBER = 'kind';

function sameNode(left: unknown, right: NodeRecord): boolean {
  if (left === right) return true;
  if (!isRecord(left)) return false;
  const [leftStart, leftEnd] = rangeOf(left);
  const [rightStart, rightEnd] = rangeOf(right);
  return leftStart === rightStart && leftEnd === rightEnd && left['type'] === right['type'];
}

function readsKind(member: NodeRecord): boolean {
  const property = member['property'];
  if (!isRecord(property)) return false;
  if (member['computed'] === true) {
    return property['type'] === 'Literal' && property['value'] === KIND_MEMBER;
  }
  return property['type'] === 'Identifier' && property['name'] === KIND_MEMBER;
}

/** Parent node types that count as handing the outcome on, whatever the reference's position. */
const HANDING_PARENTS: ReadonlySet<string> = new Set([
  'ReturnStatement',
  'ThrowStatement',
  'AwaitExpression',
  'YieldExpression',
  'SpreadElement',
  'ArrayExpression',
]);

/** The child slot of a parent type in which the identifier counts as handed on. */
const HANDING_SLOTS: ReadonlyMap<string, string> = new Map([
  ['Property', 'value'],
  ['AssignmentExpression', 'right'],
  ['VariableDeclarator', 'init'],
  ['ArrowFunctionExpression', 'body'],
]);

/** True when the identifier is one of the arguments of a call or `new`. */
function isArgument(parent: NodeRecord, identifier: NodeRecord): boolean {
  return (
    Array.isArray(parent['arguments']) &&
    (parent['arguments'] as readonly unknown[]).some((argument) => sameNode(argument, identifier))
  );
}

/** True when one reference of the outcome binding counts as looking at it (reads `kind` or hands it on). */
export function isCheckingReference(identifier: NodeRecord): boolean {
  const parent = identifier['parent'];
  if (!isRecord(parent)) return false;
  const type = String(parent['type']);
  if (type === 'MemberExpression') {
    return sameNode(parent['object'], identifier) && readsKind(parent);
  }
  if (type === 'CallExpression' || type === 'NewExpression') return isArgument(parent, identifier);
  if (HANDING_PARENTS.has(type)) return true;
  const slot = HANDING_SLOTS.get(type);
  return slot !== undefined && sameNode(parent[slot], identifier);
}

/** True when an object pattern names `kind` as a property key. */
export function patternNamesKind(pattern: NodeRecord): boolean {
  if (pattern['type'] !== 'ObjectPattern' || !Array.isArray(pattern['properties'])) return false;
  return (pattern['properties'] as readonly unknown[]).some((property) => {
    if (!isRecord(property) || property['type'] !== 'Property') return false;
    const key = property['key'];
    if (!isRecord(key)) return false;
    if (property['computed'] === true)
      return key['type'] === 'Literal' && key['value'] === KIND_MEMBER;
    return key['name'] === KIND_MEMBER || key['value'] === KIND_MEMBER;
  });
}
