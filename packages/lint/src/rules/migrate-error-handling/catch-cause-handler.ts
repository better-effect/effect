import type { SourceCode } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { soleArgument } from '../../kit/call-shapes.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { declaredVariablesAt, scopeAt } from '../../kit/node-guards.ts';
import { allIdentifierNames, memberOf } from './catch-cause-nodes.ts';
import type { Bindings, Edit } from './catch-cause-nodes.ts';

export const OUTCOME_BASE = 'o';

function guardReturn(statement: NodeRecord | undefined): NodeRecord | undefined {
  if (statement?.['type'] !== 'IfStatement' || statement['alternate'] !== null) {
    return undefined;
  }
  const consequent = statement['consequent'];
  const returned =
    isRecord(consequent) && consequent['type'] === 'BlockStatement'
      ? nodesOf(consequent['body'])[0]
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

export interface Guard {
  readonly test: NodeRecord;
  readonly rethrow: NodeRecord;
}

export interface ParsedCatch {
  readonly operand: NodeRecord;
  readonly handler: NodeRecord;
  readonly param: NodeRecord;
  readonly cause: string;
  readonly variable: Variable;
  readonly body: NodeRecord;
}

function soleParam(handler: NodeRecord): NodeRecord | undefined {
  const params = nodesOf(handler['params']);
  return params.length === 1 ? params[0] : undefined;
}

function handlerShape(call: NodeRecord): [NodeRecord, NodeRecord, NodeRecord] | undefined {
  const args = nodesOf(call['arguments']);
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
  const variable = declaredVariablesAt(sourceCode, handler).find(
    (candidate) => candidate.name === cause,
  );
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
  const scope = scopeAt(sourceCode, call);
  let outcome = OUTCOME_BASE;
  const free = (name: string): boolean =>
    !taken.has(name) && (scope === null || canIntroduceName(scope, name));
  for (let counter = 2; !free(outcome); counter += 1) {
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
  causeOf: string,
): Edit[] | undefined {
  const edits: Edit[] = [];
  const replacement = `${causeOf}(${outcome})`;
  for (const reference of parsed.variable.references) {
    const identifier = asRecord(reference.identifier);
    if (identifier === parsed.param) continue;
    const parent = parentOf(identifier);
    const member = parent === undefined ? undefined : memberOf(parent, bindings);
    if (parent !== undefined && member === 'Cause.squash' && soleArgument(parent) === identifier) {
      edits.push({ range: rangeOf(parent), text: replacement });
    } else if (!isGuardUse(guard, parent, member)) {
      return undefined;
    }
  }
  return edits;
}
