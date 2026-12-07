import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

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

const HANDING_PARENTS: ReadonlySet<string> = new Set([
  'ReturnStatement',
  'ThrowStatement',
  'AwaitExpression',
  'YieldExpression',
  'SpreadElement',
  'ArrayExpression',
]);

const HANDING_SLOTS: ReadonlyMap<string, string> = new Map([
  ['Property', 'value'],
  ['AssignmentExpression', 'right'],
  ['VariableDeclarator', 'init'],
  ['ArrowFunctionExpression', 'body'],
]);

function isArgument(parent: NodeRecord, identifier: NodeRecord): boolean {
  return (
    Array.isArray(parent['arguments']) &&
    listOf(parent['arguments']).some((argument) => sameNode(argument, identifier))
  );
}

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

export function patternNamesKind(pattern: NodeRecord): boolean {
  if (pattern['type'] !== 'ObjectPattern' || !Array.isArray(pattern['properties'])) return false;
  return listOf(pattern['properties']).some((property) => {
    if (!isRecord(property) || property['type'] !== 'Property') return false;
    const key = property['key'];
    if (!isRecord(key)) return false;
    if (property['computed'] === true)
      return key['type'] === 'Literal' && key['value'] === KIND_MEMBER;
    return key['name'] === KIND_MEMBER || key['value'] === KIND_MEMBER;
  });
}
