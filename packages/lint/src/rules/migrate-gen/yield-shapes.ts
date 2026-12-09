import type { NodeRecord } from '../../kit/ast.ts';
import { identifierName, isRecord, parentOf } from '../../kit/ast.ts';
import type { FailureScope } from './failure.ts';
import { failureStatementRange, isFailure } from './failure.ts';

/** The node types that start a nested function. */
export const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
]);

const SERVICE_NAME = Object.freeze(/^[A-Z]/);

/** True for a `yield` expression. */
export function isYield(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'YieldExpression';
}

/** Name of the service class that a `yield* Service` operand reads, if any. */
export function serviceOperand(node: unknown): string | undefined {
  const name = identifierName(node);
  return name !== undefined && SERVICE_NAME.test(name) ? name : undefined;
}

/** `(yield* Service).member` shape: the service class and the member name. */
export function serviceMember(operand: NodeRecord): { klass: string; member: string } | undefined {
  if (operand['type'] !== 'MemberExpression' || operand['computed'] === true) return undefined;
  const object = operand['object'];
  if (!isYield(object) || object['delegate'] !== true) return undefined;
  const klass = serviceOperand(object['argument']);
  const member = identifierName(operand['property']);
  return klass === undefined || member === undefined ? undefined : { klass, member };
}

/** True when a `yield*` sits where its value can be rewritten in place. */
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

/** True for the `yield* Service` object of `(yield* Service).member` that is itself the operand of a `yield*`. */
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

/**
 * True when a `yield*` sits inside a larger expression (call argument, operand of an operator, object member, ...)
 * where its value is replaced in place (T-1313). A failure operand must end a statement, which then becomes
 * `return fail(...)` (T-1378), and a yield inside another yield's operand is rewritten first (T-1330): the outer
 * operand text is copied with the inner yields already replaced.
 */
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
