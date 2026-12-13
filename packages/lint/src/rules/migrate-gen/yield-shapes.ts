import type { NodeRecord } from '../../kit/ast.ts';
import { identifierName, isRecord, parentOf } from '../../kit/ast.ts';
import type { FailureScope } from './failure.ts';
import { failureStatementRange, isFailure } from './failure.ts';

export const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
]);

const SERVICE_NAME = Object.freeze(/^[A-Z]/);

export function isYield(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'YieldExpression';
}

export function serviceOperand(node: unknown): string | undefined {
  const name = identifierName(node);
  return name !== undefined && SERVICE_NAME.test(name) ? name : undefined;
}

export function serviceMember(operand: NodeRecord): { klass: string; member: string } | undefined {
  if (operand['type'] !== 'MemberExpression' || operand['computed'] === true) return undefined;
  const object = operand['object'];
  if (!isYield(object) || object['delegate'] !== true) return undefined;
  const klass = serviceOperand(object['argument']);
  const member = identifierName(operand['property']);
  return klass === undefined || member === undefined ? undefined : { klass, member };
}

export function positionOk(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'VariableDeclarator':
      return parent['init'] === node;
    case 'AssignmentExpression':
      return parent['right'] === node && parent['operator'] === '=';
    case 'ExpressionStatement':
    case 'ReturnStatement':
      return true;
    case 'MemberExpression':
      return isServiceMemberObject(node, parent);
    default:
      return false;
  }
}

function isServiceMemberObject(node: NodeRecord, member: NodeRecord): boolean {
  const outer = parentOf(member);
  return (
    member['object'] === node &&
    outer !== undefined &&
    isYield(outer) &&
    outer['argument'] === member &&
    serviceOperand(node['argument']) !== undefined
  );
}

export function inlinePositionOk(node: NodeRecord, scope: FailureScope): boolean {
  if (isFailure(node['argument'], scope.bindings)) {
    return failureStatementRange(node, scope) !== undefined;
  }
  if (positionOk(node)) return true;
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (FUNCTIONS.has(String(up['type']))) return true;
  }
  return false;
}
