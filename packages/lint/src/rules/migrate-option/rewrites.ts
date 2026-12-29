import type { Type } from 'typescript';
import {
  asNode,
  asRecord,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { optionValueCanBeNull, representationOf } from './representation.ts';
import type { Edit, Finding, Representation, Scan } from './representation.ts';
import {
  checkerOf,
  editOf,
  isStableSubject,
  needsParensAsOperand,
  renderEdits,
  textOf,
  typeOfNode,
  variableAtName,
  wrapInContext,
} from './representation.ts';

type ValueMember = 'some' | 'none' | 'isSome' | 'isNone';

interface MatchParts {
  readonly subject: NodeRecord;
  readonly onNone: NodeRecord;
  readonly onSome: NodeRecord;
}

function variableExpectedType(
  scan: Scan,
  parent: NodeRecord | undefined,
  call: NodeRecord,
): Type | undefined {
  if (parent?.['type'] !== 'VariableDeclarator' || parent['init'] !== call) return undefined;
  const id = parent['id'];
  return isRecord(id) && isRecord(id['typeAnnotation']) ? typeOfNode(scan, id) : undefined;
}

function arrowExpectedType(
  scan: Scan,
  parent: NodeRecord | undefined,
  call: NodeRecord,
): Type | undefined {
  if (parent?.['type'] !== 'ArrowFunctionExpression' || parent['body'] !== call) return undefined;
  const returnType = parent['returnType'];
  return isRecord(returnType) && isRecord(returnType['typeAnnotation'])
    ? typeOfNode(scan, returnType['typeAnnotation'])
    : undefined;
}

function expectedTypeOfCall(scan: Scan, call: NodeRecord): Type | undefined {
  const parent = parentOf(call);
  return variableExpectedType(scan, parent, call) ?? arrowExpectedType(scan, parent, call);
}

function representationOfCall(scan: Scan, call: NodeRecord): Representation {
  const checker = checkerOf(scan);
  if (checker === undefined) return 'undecided';
  const expected = expectedTypeOfCall(scan, call);
  if (expected !== undefined) {
    const expectedRepresentation = representationOf(checker, expected, scan.strict);
    if (expectedRepresentation !== 'undecided') return expectedRepresentation;
  }
  const ownType = typeOfNode(scan, call);
  return ownType === undefined ? 'undecided' : representationOf(checker, ownType, scan.strict);
}

export function representationOfOperand(scan: Scan, operand: NodeRecord): Representation {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, operand);
  return checker === undefined || type === undefined
    ? 'undecided'
    : representationOf(checker, type, scan.strict);
}

type Decided = 'plain' | 'union' | Finding;

export function decidedOperand(scan: Scan, call: NodeRecord, operand: NodeRecord): Decided {
  if (scan.typed === undefined) return { node: call, messageId: 'needsTypes' };
  const decided = representationOfOperand(scan, operand);
  return decided === 'undecided' ? { node: call, messageId: 'fallbackRepresentation' } : decided;
}

export function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

export function hasSpread(args: readonly NodeRecord[]): boolean {
  return args.some((argument) => argument['type'] === 'SpreadElement');
}

function asArrowBodyObject(call: NodeRecord, text: string): string {
  const parent = parentOf(call);
  return parent?.['type'] === 'ArrowFunctionExpression' && parent['body'] === call
    ? `(${text})`
    : text;
}

export function operandText(scan: Scan, operand: NodeRecord): string {
  const text = textOf(scan, operand);
  const type = operand['type'];
  return type === 'Identifier' || type === 'MemberExpression' || type === 'CallExpression'
    ? text
    : `(${text})`;
}

export function unionText(member: 'some' | 'none', value: string): string {
  return member === 'some'
    ? `{ kind: 'some' as const, value: ${value} }`
    : `{ kind: 'none' as const }`;
}

function constructFinding(scan: Scan, call: NodeRecord, member: 'some' | 'none'): Finding {
  const args = argumentsOf(call);
  const decided = representationOfCall(scan, call);
  if (decided === 'undecided') return { node: call, messageId: 'fallbackRepresentation' };
  const value = args[0] === undefined ? '' : textOf(scan, args[0]);
  let text = 'undefined';
  if (decided === 'union') text = unionText(member, value);
  else if (member === 'some') text = value;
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
  const isSome = member === 'isSome';
  const text =
    decided === 'plain'
      ? `${subject} ${isSome ? '!==' : '==='} undefined`
      : `${subject}.kind === '${isSome ? 'some' : 'none'}'`;
  return { node: call, messageId: 'autoTest', edit: editOf(call, wrapInContext(call, text)) };
}

export function valueCallFinding(scan: Scan, call: NodeRecord, member: ValueMember): Finding {
  const args = argumentsOf(call);
  const arity = member === 'none' ? 0 : 1;
  if (args.length !== arity || hasSpread(args)) return { node: call, messageId: 'fallbackShape' };
  if (scan.typed === undefined) return { node: call, messageId: 'needsTypes' };
  return member === 'some' || member === 'none'
    ? constructFinding(scan, call, member)
    : testFinding(scan, call, member);
}

export function shape(node: NodeRecord): Finding {
  return { node, messageId: 'fallbackShape' };
}

function handlerProperty(property: NodeRecord): readonly [string, NodeRecord] | undefined {
  const key = identifierName(property['key']);
  const value = property['value'];
  const valid =
    property['type'] === 'Property' &&
    property['computed'] !== true &&
    property['method'] !== true &&
    property['kind'] === 'init' &&
    isRecord(value);
  return key === undefined || !valid ? undefined : [key, property];
}

function handlerProperties(object: NodeRecord): Map<string, NodeRecord> | undefined {
  const found = new Map<string, NodeRecord>();
  for (const property of nodesOf(object['properties'])) {
    const entry = handlerProperty(property);
    if (entry === undefined) return undefined;
    found.set(...entry);
  }
  return found.size === 2 && found.has('onNone') && found.has('onSome') ? found : undefined;
}

export function plainArrowBody(node: NodeRecord, arity: number): NodeRecord | undefined {
  const body = node['body'];
  const params = nodesOf(node['params']);
  if (node['type'] !== 'ArrowFunctionExpression' || node['async'] === true) return undefined;
  return params.length <= arity && node['expression'] === true && isRecord(body) ? body : undefined;
}

function branchText(body: NodeRecord, text: string): string {
  return body['type'] === 'SequenceExpression' ? `(${text})` : text;
}

export function noneText(value: NodeRecord, scan: Scan): string | undefined {
  if (value['type'] === 'Identifier') return `${identifierName(value) ?? ''}()`;
  const body = plainArrowBody(value, 0);
  return body === undefined ? undefined : branchText(body, textOf(scan, body));
}

function isSkippedReference(candidate: NodeRecord, parent: NodeRecord | undefined): boolean {
  const memberName =
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === candidate &&
    parent['computed'] !== true;
  const keyOnly =
    parent?.['type'] === 'Property' && parent['key'] === candidate && parent['shorthand'] !== true;
  return memberName || keyOnly;
}

function editForReference(
  candidate: NodeRecord,
  parent: NodeRecord | undefined,
  parameterName: string,
  replacement: string,
): Edit | undefined {
  if (parent?.['type'] !== 'Property' || parent['shorthand'] !== true) {
    const [start, end] = rangeOf(candidate);
    return { start, end, text: replacement };
  }
  if (parent['value'] !== candidate) return undefined;
  const [start, end] = rangeOf(parent);
  return { start, end, text: `${parameterName}: ${replacement}` };
}

function someArrowText(
  body: NodeRecord,
  parameter: NodeRecord,
  scan: Scan,
  subjectName: string,
  subject: NodeRecord,
  replacement: string,
): string | undefined {
  const parameterName = identifierName(parameter);
  if (parameterName === undefined || parameter['type'] !== 'Identifier') return undefined;
  const [variable] = declaredVariablesAt(scan.sourceCode, parentOf(parameter));
  const subjectVariable = variableAtName(scan, subject, subjectName);
  if (variable === undefined || subjectVariable === undefined) return undefined;
  const edits: Edit[] = [];
  for (const reference of variable.references) {
    const candidate = asRecord(reference.identifier);
    if (reference.identifier === asNode(parameter)) continue;
    const parent = parentOf(candidate);
    if (isSkippedReference(candidate, parent)) continue;
    if (variableAtName(scan, candidate, subjectName) !== subjectVariable) return undefined;
    const edit = editForReference(candidate, parent, parameterName, replacement);
    if (edit !== undefined) edits.push(edit);
  }
  return renderEdits(scan, body, edits);
}

function someText(
  value: NodeRecord,
  scan: Scan,
  subjectName: string,
  subject: NodeRecord,
  replacement: string,
): string | undefined {
  if (value['type'] === 'Identifier') return `${identifierName(value) ?? ''}(${replacement})`;
  const body = plainArrowBody(value, 1);
  if (body === undefined) return undefined;
  const [parameter] = nodesOf(value['params']);
  const text =
    parameter === undefined
      ? textOf(scan, body)
      : someArrowText(body, parameter, scan, subjectName, subject, replacement);
  return text === undefined ? undefined : branchText(body, text);
}

export function commentOutside(
  scan: Scan,
  call: NodeRecord,
  handlers: readonly NodeRecord[],
): boolean {
  const [start, end] = rangeOf(call);
  let cursor = start;
  let outside = '';
  for (const [from, to] of handlers.map(rangeOf).toSorted((left, right) => left[0] - right[0])) {
    outside += scan.text.slice(cursor, from);
    cursor = to;
  }
  outside += scan.text.slice(cursor, end);
  return outside.includes('/*') || outside.includes('//');
}

function matchParts(scan: Scan, call: NodeRecord): MatchParts | undefined {
  const args = argumentsOf(call);
  const [subject, object] = args;
  if (args.length !== 2 || subject === undefined || object === undefined) return undefined;
  if (!isStableSubject(scan, subject) || object['type'] !== 'ObjectExpression') return undefined;
  const handlers = handlerProperties(object);
  const onNone = handlers?.get('onNone');
  const onSome = handlers?.get('onSome');
  return onNone === undefined || onSome === undefined ? undefined : { subject, onNone, onSome };
}

function valueForRepresentation(subject: string, decided: Representation): string {
  return decided === 'plain' ? subject : `${subject}.value`;
}

function matchText(
  scan: Scan,
  call: NodeRecord,
  parts: MatchParts,
  decided: Representation,
  subjectName: string,
): string | undefined {
  const noneValue = parts.onNone['value'];
  const someValue = parts.onSome['value'];
  if (!isRecord(noneValue) || !isRecord(someValue)) return undefined;
  const none = noneText(noneValue, scan);
  const some = someText(
    someValue,
    scan,
    subjectName,
    parts.subject,
    valueForRepresentation(subjectName, decided),
  );
  const handlers = [parts.onNone, parts.onSome];
  if (none === undefined || some === undefined || commentOutside(scan, call, handlers))
    return undefined;
  const test =
    decided === 'plain' ? `${subjectName} === undefined` : `${subjectName}.kind === 'none'`;
  return `${test} ? ${none} : ${some}`;
}

export function matchFinding(scan: Scan, call: NodeRecord): Finding {
  const parts = matchParts(scan, call);
  if (parts === undefined) return shape(call);
  const decided = decidedOperand(scan, call, parts.subject);
  if (typeof decided !== 'string') return decided;
  const subjectName = identifierName(parts.subject) ?? '';
  const text = matchText(scan, call, parts, decided, subjectName);
  return text === undefined
    ? shape(call)
    : { node: call, messageId: 'autoMatch', edit: editOf(call, wrapInContext(call, text)) };
}

function nullableSubject(scan: Scan, subject: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, subject);
  return (
    checker !== undefined && type !== undefined && optionValueCanBeNull(checker, type, scan.strict)
  );
}

function fallbackText(fallback: NodeRecord, body: NodeRecord, scan: Scan): string {
  const text =
    fallback['type'] === 'Identifier' ? `${identifierName(fallback) ?? ''}()` : textOf(scan, body);
  return needsParensAsOperand(body) ? `(${text})` : text;
}

function ternaryGetOrElse(
  scan: Scan,
  call: NodeRecord,
  subject: NodeRecord,
  decided: Representation,
  fallback: string,
): Finding {
  if (!isStableSubject(scan, subject)) return shape(call);
  const name = identifierName(subject) ?? '';
  const text =
    decided === 'plain'
      ? `${name} === undefined ? ${fallback} : ${name}`
      : `${name}.kind === 'some' ? ${name}.value : ${fallback}`;
  return { node: call, messageId: 'autoGetOrElse', edit: editOf(call, wrapInContext(call, text)) };
}

export function getOrElseFinding(scan: Scan, call: NodeRecord): Finding {
  const args = argumentsOf(call);
  const [subject, fallback] = args;
  if (args.length !== 2 || subject === undefined || fallback === undefined) return shape(call);
  const body = fallback['type'] === 'Identifier' ? fallback : plainArrowBody(fallback, 0);
  if (body === undefined) return shape(call);
  const decided = decidedOperand(scan, call, subject);
  if (typeof decided !== 'string') return decided;
  const value = fallbackText(fallback, body, scan);
  if (decided === 'plain' && !nullableSubject(scan, subject)) {
    const text = `${operandText(scan, subject)} ?? ${value}`;
    return {
      node: call,
      messageId: 'autoGetOrElse',
      edit: editOf(call, wrapInContext(call, text)),
    };
  }
  return ternaryGetOrElse(scan, call, subject, decided, value);
}
