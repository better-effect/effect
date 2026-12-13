import type { Type } from 'typescript';
import { isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { representationOf } from './representation.ts';
import type { Representation } from './representation.ts';
import { checkerOf, editOf, textOf, typeOfNode, wrapInContext } from './scan.ts';
import type { Finding, Scan } from './scan.ts';

function declaredTypeOfParent(scan: Scan, parent: NodeRecord): Type | undefined {
  const id = parent['id'];
  return isRecord(id) && isRecord(id['typeAnnotation']) ? typeOfNode(scan, id) : undefined;
}

function returnTypeOfParent(scan: Scan, parent: NodeRecord): Type | undefined {
  const returns = parent['returnType'];
  return isRecord(returns) && isRecord(returns['typeAnnotation'])
    ? typeOfNode(scan, returns['typeAnnotation'])
    : undefined;
}

function expectedTypeOf(scan: Scan, call: NodeRecord): Type | undefined {
  const parent = parentOf(call);
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === call) {
    return declaredTypeOfParent(scan, parent);
  }
  if (parent?.['type'] === 'ArrowFunctionExpression' && parent['body'] === call) {
    return returnTypeOfParent(scan, parent);
  }
  return undefined;
}

export function representationOfCall(scan: Scan, call: NodeRecord): Representation {
  const checker = checkerOf(scan);
  if (checker === undefined) return 'undecided';
  const expected = expectedTypeOf(scan, call);
  const decided =
    expected === undefined ? 'undecided' : representationOf(checker, expected, scan.strict);
  if (decided !== 'undecided') return decided;
  const own = typeOfNode(scan, call);
  return own === undefined ? 'undecided' : representationOf(checker, own, scan.strict);
}

export function representationOfOperand(scan: Scan, operand: NodeRecord): Representation {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, operand);
  if (checker === undefined || type === undefined) return 'undecided';
  return representationOf(checker, type, scan.strict);
}

function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function hasSpread(args: readonly NodeRecord[]): boolean {
  return args.some((argument) => argument['type'] === 'SpreadElement');
}

function asArrowBodyObject(call: NodeRecord, text: string): string {
  const parent = parentOf(call);
  return parent?.['type'] === 'ArrowFunctionExpression' && parent['body'] === call
    ? `(${text})`
    : text;
}

function operandText(scan: Scan, operand: NodeRecord): string {
  const text = textOf(scan, operand);
  const type = operand['type'];
  return type === 'Identifier' || type === 'MemberExpression' || type === 'CallExpression'
    ? text
    : `(${text})`;
}

function constructText(decided: Representation, member: 'some' | 'none', value: string): string {
  if (decided === 'union') return unionText(member, value);
  return member === 'some' ? value : 'undefined';
}

function unionText(member: 'some' | 'none', value: string): string {
  return member === 'some'
    ? `{ kind: 'some' as const, value: ${value} }`
    : `{ kind: 'none' as const }`;
}

function constructFinding(scan: Scan, call: NodeRecord, member: 'some' | 'none'): Finding {
  const args = argumentsOf(call);
  const decided = representationOfCall(scan, call);
  if (decided === 'undecided') return { node: call, messageId: 'fallbackRepresentation' };
  const value = args[0] === undefined ? '' : textOf(scan, args[0]);
  const text = constructText(decided, member, value);
  return {
    node: call,
    messageId: 'autoConstruct',
    edit: editOf(call, asArrowBodyObject(call, text)),
  };
}

function testFinding(scan: Scan, call: NodeRecord, member: 'isSome' | 'isNone'): Finding {
  const [operand] = argumentsOf(call);
  if (operand === undefined) return { node: call, messageId: 'fallbackShape' };
  const decided = representationOfOperand(scan, operand);
  if (decided === 'undecided') return { node: call, messageId: 'fallbackRepresentation' };
  const subject = operandText(scan, operand);
  const some = member === 'isSome';
  const text =
    decided === 'plain'
      ? `${subject} ${some ? '!==' : '==='} undefined`
      : `${subject}.kind === '${some ? 'some' : 'none'}'`;
  return {
    node: call,
    messageId: 'autoTest',
    edit: editOf(call, wrapInContext(call, text)),
  };
}

export function valueCallFinding(
  scan: Scan,
  call: NodeRecord,
  member: 'some' | 'none' | 'isSome' | 'isNone',
): Finding {
  const args = argumentsOf(call);
  const arity = member === 'none' ? 0 : 1;
  if (args.length !== arity || hasSpread(args)) return { node: call, messageId: 'fallbackShape' };
  if (scan.typed === undefined) return { node: call, messageId: 'needsTypes' };
  if (member === 'some' || member === 'none') return constructFinding(scan, call, member);
  return testFinding(scan, call, member);
}
