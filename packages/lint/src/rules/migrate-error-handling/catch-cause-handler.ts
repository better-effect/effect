import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { soleArgument } from '../../kit/call-shapes.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { wrapTernary } from '../migrate-run/exit-usage.ts';
import { allIdentifierNames, memberOf } from './catch-cause-nodes.ts';
import type { Bindings, Edit } from './catch-cause-nodes.ts';

type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];
type ScopeArgument = Parameters<SourceCode['getScope']>[0];

export const OUTCOME_BASE = 'o';

function guardReturn(statement: NodeRecord | undefined): NodeRecord | undefined {
  if (
    statement === undefined ||
    statement['type'] !== 'IfStatement' ||
    statement['alternate'] !== null
  ) {
    return undefined;
  }
  const consequent = statement['consequent'];
  const returned =
    isRecord(consequent) && consequent['type'] === 'BlockStatement'
      ? (consequent['body'] as readonly NodeRecord[])[0]
      : consequent;
  return isRecord(returned) && returned['type'] === 'ReturnStatement' ? returned : undefined;
}

function isCauseCall(
  node: unknown,
  member: string,
  cause: string,
  bindings: Bindings,
): node is NodeRecord {
  return (
    isRecord(node) &&
    memberOf(node, bindings) === member &&
    identifierName(soleArgument(node)) === cause
  );
}

export function guardOf(
  statement: NodeRecord | undefined,
  cause: string,
  bindings: Bindings,
): { readonly test: NodeRecord; readonly rethrow: NodeRecord } | undefined {
  const returned = guardReturn(statement);
  if (statement === undefined || returned === undefined) return undefined;
  const test = statement['test'];
  const rethrow = returned['argument'];
  if (
    !isCauseCall(test, 'Cause.hasInterruptsOnly', cause, bindings) ||
    !isCauseCall(rethrow, 'Effect.failCause', cause, bindings)
  ) {
    return undefined;
  }
  return { test, rethrow };
}

export type Variable = ReturnType<SourceCode['getDeclaredVariables']>[number];

export type Guard = { readonly test: NodeRecord; readonly rethrow: NodeRecord };

export interface ParsedCatch {
  readonly operand: NodeRecord;
  readonly handler: NodeRecord;
  readonly param: NodeRecord;
  readonly cause: string;
  readonly variable: Variable;
  readonly body: NodeRecord;
}

function soleParam(handler: NodeRecord): NodeRecord | undefined {
  const params = handler['params'];
  return Array.isArray(params) && params.length === 1 ? (params[0] as NodeRecord) : undefined;
}

function handlerShape(call: NodeRecord): [NodeRecord, NodeRecord, NodeRecord] | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const [operand, handler] = args;
  if (args.length !== 2 || operand === undefined || handler === undefined) return undefined;
  if (operand['type'] === 'SpreadElement' || handler['type'] !== 'ArrowFunctionExpression') {
    return undefined;
  }
  const param = handler['async'] === true ? undefined : soleParam(handler);
  return param === undefined ? undefined : [operand, handler, param];
}

export function parseCatch(sourceCode: SourceCode, call: NodeRecord): ParsedCatch | undefined {
  const shape = handlerShape(call);
  if (shape === undefined) return undefined;
  const [operand, handler, param] = shape;
  const cause = identifierName(param);
  if (cause === undefined) return undefined;
  const variable = sourceCode
    .getDeclaredVariables(handler as unknown as DeclaredNode)
    .find((candidate) => candidate.name === cause);
  const body = handler['body'];
  if (variable === undefined || !isRecord(body)) return undefined;
  return { operand, handler, param, cause, variable, body };
}

export function freshOutcome(
  sourceCode: SourceCode,
  call: NodeRecord,
  parsed: ParsedCatch,
): string {
  const taken = new Set<string>();
  allIdentifierNames(parsed.handler, taken);
  allIdentifierNames(parsed.operand, taken);
  const scope = sourceCode.getScope(asNode(call) as unknown as ScopeArgument);
  let outcome = OUTCOME_BASE;
  for (let counter = 2; taken.has(outcome) || !canIntroduceName(scope, outcome); counter += 1) {
    outcome = `${OUTCOME_BASE}${String(counter)}`;
  }
  return outcome;
}

function isGuardUse(
  guard: Guard | undefined,
  parent: NodeRecord | undefined,
  member: string | undefined,
): boolean {
  if (guard === undefined || (parent !== guard.test && parent !== guard.rethrow)) return false;
  return member === 'Cause.hasInterruptsOnly' || member === 'Effect.failCause';
}

export function squashEdits(
  parsed: ParsedCatch,
  guard: Guard | undefined,
  bindings: Bindings,
  outcome: string,
): Edit[] | undefined {
  const edits: Edit[] = [];
  const failureOrDefect = `${outcome}.kind === 'defect' ? ${outcome}.defect : ${outcome}.error`;
  const replacement =
    guard === undefined
      ? `${outcome}.kind === 'aborted' ? ${outcome}.reason : ${failureOrDefect}`
      : failureOrDefect;
  for (const reference of parsed.variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === parsed.param) continue;
    const parent = parentOf(identifier);
    const member = parent === undefined ? undefined : memberOf(parent, bindings);
    if (parent !== undefined && member === 'Cause.squash' && soleArgument(parent) === identifier) {
      edits.push({ range: rangeOf(parent), text: wrapTernary(parent, replacement) });
    } else if (!isGuardUse(guard, parent, member)) {
      return undefined;
    }
  }
  return edits;
}
