import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { childOf } from '../../kit/node-guards.ts';

export type ReferencesOf = (declarator: NodeRecord) => readonly NodeRecord[];

export interface FailureScope {
  readonly sourceCode: SourceCode;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly referencesOf: ReferencesOf;
}

const STATEMENT_LISTS: ReadonlySet<string> = new Set(['BlockStatement', 'SwitchCase']);

const LATE_TARGETS: ReadonlySet<string> = new Set(['Identifier', 'ObjectPattern', 'ArrayPattern']);

export function isFailure(operand: unknown, bindings: ReadonlyMap<string, EffectBinding>): boolean {
  if (!isRecord(operand)) return false;
  if (operand['type'] === 'NewExpression') return true;
  return (
    operand['type'] === 'CallExpression' &&
    isMember(effectMemberOf(operand['callee'], bindings), 'Effect', 'fail')
  );
}

function within(inner: NodeRecord, outer: NodeRecord): boolean {
  const [start, end] = rangeOf(outer);
  const [innerStart, innerEnd] = rangeOf(inner);
  return start <= innerStart && innerEnd <= end;
}

function unreadDeclaration(declarator: NodeRecord, scope: FailureScope): NodeRecord | undefined {
  const declaration = parentOf(declarator);
  const list = declaration?.['declarations'];
  if (declaration === undefined || !Array.isArray(list) || list.length !== 1) return undefined;
  if (!STATEMENT_LISTS.has(String(parentOf(declaration)?.['type']))) return undefined;
  const id = childOf(declarator, 'id');
  if (id === undefined) return undefined;
  const read = scope.referencesOf(declarator).some((reference) => !within(reference, id));
  return read ? undefined : declaration;
}

function assignmentStatement(assignment: NodeRecord): NodeRecord | undefined {
  const statement = parentOf(assignment);
  const left = assignment['left'];
  const late = isRecord(left) && LATE_TARGETS.has(String(left['type']));
  return assignment['operator'] === '=' && late && statement?.['type'] === 'ExpressionStatement'
    ? statement
    : undefined;
}

function endedStatement(y: NodeRecord, scope: FailureScope): NodeRecord | undefined {
  const parent = parentOf(y);
  switch (parent?.['type']) {
    case 'ExpressionStatement':
    case 'ReturnStatement':
      return parent;
    case 'VariableDeclarator':
      return parent['init'] === y ? unreadDeclaration(parent, scope) : undefined;
    case 'AssignmentExpression':
      return parent['right'] === y ? assignmentStatement(parent) : undefined;
    default:
      return undefined;
  }
}

function hasOtherYield(node: NodeRecord, y: NodeRecord): boolean {
  if (node === y) return false;
  if (node['type'] === 'YieldExpression') return true;
  return childNodes(node).some((child) => hasOtherYield(child, y));
}

export function failureStatementRange(
  y: NodeRecord,
  scope: FailureScope,
): readonly [number, number] | undefined {
  if (!isFailure(y['argument'], scope.bindings)) return undefined;
  const statement = endedStatement(y, scope);
  if (statement === undefined || hasOtherYield(statement, y)) return undefined;
  const [start, end] = rangeOf(statement);
  return [start, scope.sourceCode.text[end - 1] === ';' ? end - 1 : end];
}
