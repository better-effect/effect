import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** Reads the identifiers that refer to the variables a declarator declares, its own declaring names included. */
export type ReferencesOf = (declarator: NodeRecord) => readonly NodeRecord[];

/** What the failure checks need from the rule. */
export interface FailureScope {
  readonly sourceCode: SourceCode;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly referencesOf: ReferencesOf;
}

/** Containers whose statements run in order, so a declaration there can be replaced by a statement (T-1378). */
const STATEMENT_LISTS: ReadonlySet<string> = new Set(['BlockStatement', 'SwitchCase']);

/** Assignment targets evaluated after the right side, so dropping them changes nothing (a member's object is not). */
const LATE_TARGETS: ReadonlySet<string> = new Set(['Identifier', 'ObjectPattern', 'ArrayPattern']);

/** True for a failure operand: `new X(...)` or `Effect.fail(...)`; the generator never resumes after it. */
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

/**
 * The declaration of `declarator` when it can be dropped: its only declarator, directly in a statement list, and no
 * name it declares is read (a read would then refer to an outer name or to nothing).
 */
function unreadDeclaration(declarator: NodeRecord, scope: FailureScope): NodeRecord | undefined {
  const declaration = parentOf(declarator);
  const list = declaration?.['declarations'];
  if (declaration === undefined || !Array.isArray(list) || list.length !== 1) return undefined;
  if (!STATEMENT_LISTS.has(String(parentOf(declaration)?.['type']))) return undefined;
  const id = declarator['id'] as NodeRecord;
  const read = scope.referencesOf(declarator).some((reference) => !within(reference, id));
  return read ? undefined : declaration;
}

/** The expression statement of a plain `=` to a name or a pattern. */
function assignmentStatement(assignment: NodeRecord): NodeRecord | undefined {
  const statement = parentOf(assignment);
  const left = assignment['left'];
  const late = isRecord(left) && LATE_TARGETS.has(String(left['type']));
  return assignment['operator'] === '=' && late && statement?.['type'] === 'ExpressionStatement'
    ? statement
    : undefined;
}

/** The statement a `yield*` ends by itself (its value is never used), else undefined. */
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

/** True when `node` holds a `yield` other than `y` and outside it (in a declared pattern, say). */
function hasOtherYield(node: NodeRecord, y: NodeRecord): boolean {
  if (node === y) return false;
  if (node['type'] === 'YieldExpression') return true;
  return childNodes(node).some((child) => hasOtherYield(child, y));
}

/**
 * Source range a failure `yield*` replaces with `return fail(...)` / `throw ...` (T-1378): the whole statement it
 * ends, parentheses included, up to but not including its own semicolon. Undefined when `y` is not a failure or
 * ends no statement; such a failure has no automatic rewrite.
 */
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
