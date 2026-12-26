import type { Fix, Fixer, Scope, Variable } from '@oxlint/plugins';
import { identifierName, isRecord, nodesOf, parentOf, span } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { writtenApartFromDeclaration } from '../../kit/core-callee.ts';
import { variableNamed } from '../../kit/imports.ts';

export const DEFAULT_RUN_SIGNAL = 'ctx.signal';
export const CONTROLLER_CLASS = 'AbortController';
export const SIGNAL_MEMBER = 'signal';
export const ANY_HOLDER = 'AbortSignal';
export const ANY_MEMBER = 'any';

export interface ControllerSignal {
  readonly member: NodeRecord;
  readonly controller: string;
  readonly anyArray: NodeRecord | undefined;
}

function isCallLike(node: NodeRecord | undefined): node is NodeRecord {
  return node?.['type'] === 'CallExpression' || node?.['type'] === 'NewExpression';
}

function isDirectArgument(node: NodeRecord, call: NodeRecord | undefined): boolean {
  return isCallLike(call) && nodesOf(call['arguments']).includes(node);
}

function isAnyCall(call: NodeRecord | undefined, array: NodeRecord, scope: Scope | null): boolean {
  if (call?.['type'] !== 'CallExpression' || nodesOf(call['arguments']).at(0) !== array) {
    return false;
  }
  const callee = call['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['object']) === ANY_HOLDER &&
    identifierName(callee['property']) === ANY_MEMBER &&
    isUnshadowed(scope, ANY_HOLDER)
  );
}

function isUnshadowed(scope: Scope | null, name: string): boolean {
  const variable = variableNamed(scope, name);
  return variable === undefined || variable.defs.length === 0;
}

function isJudgedShape(member: NodeRecord): boolean {
  return (
    member['type'] === 'MemberExpression' &&
    member['computed'] !== true &&
    isRecord(member['object']) &&
    member['object']['type'] === 'Identifier' &&
    identifierName(member['property']) === SIGNAL_MEMBER
  );
}

function holdingArrayOf(member: NodeRecord, scope: Scope | null): NodeRecord | undefined {
  const parent = parentOf(member);
  if (parent?.['type'] !== 'ArrayExpression') return undefined;
  return isAnyCall(parentOf(parent), parent, scope) ? parent : undefined;
}

function isJudgedPosition(member: NodeRecord, scope: Scope | null): boolean {
  const parent = parentOf(member);
  if (isDirectArgument(member, parent)) return true;
  if (parent?.['type'] === 'Property' && parent['value'] === member) {
    const literal = parentOf(parent);
    return literal?.['type'] === 'ObjectExpression' && isDirectArgument(literal, parentOf(literal));
  }
  return holdingArrayOf(member, scope) !== undefined;
}

function isControllerInit(init: unknown): boolean {
  return (
    isRecord(init) &&
    init['type'] === 'NewExpression' &&
    identifierName(init['callee']) === CONTROLLER_CLASS
  );
}

function declaratorOf(variable: Variable): NodeRecord | undefined {
  const definition = variable.defs.at(0);
  if (variable.defs.length !== 1 || definition?.type !== 'Variable') return undefined;
  const declarator: unknown = definition.node;
  return isRecord(declarator) && declarator['type'] === 'VariableDeclarator'
    ? declarator
    : undefined;
}

function isControllerDeclarator(variable: Variable, scope: Scope | null): boolean {
  const declarator = declaratorOf(variable);
  return (
    declarator !== undefined &&
    identifierName(declarator['id']) !== undefined &&
    isControllerInit(declarator['init']) &&
    !writtenApartFromDeclaration(variable) &&
    isUnshadowed(scope, CONTROLLER_CLASS)
  );
}

export function controllerSignalAt(
  member: NodeRecord,
  scope: Scope | null,
): ControllerSignal | undefined {
  if (!isJudgedShape(member) || !isJudgedPosition(member, scope)) return undefined;
  const controller = identifierName(member['object']);
  if (controller === undefined) return undefined;
  const variable = variableNamed(scope, controller);
  if (variable === undefined || !isControllerDeclarator(variable, scope)) return undefined;
  return { member, controller, anyArray: holdingArrayOf(member, scope) };
}

export function isLinked(
  found: ControllerSignal,
  runText: string | undefined,
  source: string,
): boolean {
  if (runText === undefined || found.anyArray === undefined) return false;
  return nodesOf(found.anyArray['elements']).some((element) => {
    const [start, end] = span(element);
    return source.slice(start, end) === runText;
  });
}

export function linkEdit(found: ControllerSignal, run: string, fixer: Fixer): Fix {
  const range = span(found.member);
  return found.anyArray === undefined
    ? fixer.replaceTextRange(
        range,
        `${ANY_HOLDER}.${ANY_MEMBER}([${run}, ${found.controller}.${SIGNAL_MEMBER}])`,
      )
    : fixer.insertTextBeforeRange(range, `${run}, `);
}
