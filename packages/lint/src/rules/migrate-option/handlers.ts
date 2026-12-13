import {
  descendantNodes,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Representation } from './representation.ts';
import { optionValueCanBeNull } from './representation.ts';
import { representationOfOperand } from './value-calls.ts';
import {
  checkerOf,
  editOf,
  isStableSubject,
  needsParensAsOperand,
  renderEdits,
  textOf,
  typeOfNode,
  wrapInContext,
} from './scan.ts';
import type { Edit, Finding, Scan } from './scan.ts';

interface MatchParts {
  readonly subject: NodeRecord;
  readonly onNone: NodeRecord;
  readonly onSome: NodeRecord;
}

function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function shape(node: NodeRecord): Finding {
  return { node, messageId: 'fallbackShape' };
}

function needsTypes(node: NodeRecord): Finding {
  return { node, messageId: 'needsTypes' };
}

function undecidedRepresentation(node: NodeRecord): Finding {
  return { node, messageId: 'fallbackRepresentation' };
}

function plainArrowBody(node: NodeRecord, arity: number): NodeRecord | undefined {
  const body = node['body'];
  const params = nodesOf(node['params']);
  if (node['type'] !== 'ArrowFunctionExpression' || node['async'] === true) return undefined;
  if (params.length > arity || node['expression'] !== true || !isRecord(body)) return undefined;
  return body;
}

function isPlainHandler(property: NodeRecord): boolean {
  return (
    property['type'] === 'Property' &&
    property['computed'] !== true &&
    property['method'] !== true &&
    property['kind'] === 'init' &&
    isRecord(property['value'])
  );
}

function handlerProperties(object: NodeRecord): Map<string, NodeRecord> | undefined {
  const found = new Map<string, NodeRecord>();
  for (const property of nodesOf(object['properties'])) {
    const key = identifierName(property['key']);
    if (key === undefined || !isPlainHandler(property)) return undefined;
    found.set(key, property);
  }
  return found.size === 2 && found.has('onNone') && found.has('onSome') ? found : undefined;
}

function noneText(value: NodeRecord, scan: Scan): string | undefined {
  if (value['type'] === 'Identifier') return `${identifierName(value) ?? ''}()`;
  const body = plainArrowBody(value, 0);
  return body === undefined ? undefined : textOf(scan, body);
}

function optionalName(node: unknown): readonly string[] {
  const name = identifierName(node);
  return name === undefined ? [] : [name];
}

function namesDeclaredBy(node: NodeRecord): readonly string[] {
  if (node['type'] === 'VariableDeclarator') return optionalName(node['id']);
  if (node['type'] === 'FunctionExpression' || node['type'] === 'ArrowFunctionExpression') {
    return nodesOf(node['params']).flatMap(optionalName);
  }
  return [];
}

function bindingNames(node: NodeRecord): readonly string[] {
  return [node, ...descendantNodes(node)].flatMap(namesDeclaredBy);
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
  param: string,
  valueText: string,
): Edit | undefined {
  if (parent?.['type'] !== 'Property' || parent['shorthand'] !== true) {
    const [start, end] = rangeOf(candidate);
    return { start, end, text: valueText };
  }
  if (parent['value'] !== candidate) return undefined;
  const [start, end] = rangeOf(parent);
  return { start, end, text: `${param}: ${valueText}` };
}

function referenceEdits(body: NodeRecord, param: string, valueText: string): readonly Edit[] {
  return [body, ...descendantNodes(body)].flatMap((candidate) => {
    if (identifierName(candidate) !== param) return [];
    const parent = parentOf(candidate);
    if (isSkippedReference(candidate, parent)) return [];
    const edit = editForReference(candidate, parent, param, valueText);
    return edit === undefined ? [] : [edit];
  });
}

function someText(
  value: NodeRecord,
  scan: Scan,
  subject: string,
  valueText: string,
): string | undefined {
  if (value['type'] === 'Identifier') return `${identifierName(value) ?? ''}(${valueText})`;
  const body = plainArrowBody(value, 1);
  const [param] = nodesOf(value['params']);
  if (body === undefined) return undefined;
  if (param === undefined) return textOf(scan, body);
  const name = identifierName(param);
  if (name === undefined || param['type'] !== 'Identifier') return undefined;
  if (bindingNames(body).some((bound) => bound === name || bound === subject)) return undefined;
  return renderEdits(scan, body, referenceEdits(body, name, valueText));
}

function commentOutside(scan: Scan, call: NodeRecord, handlers: readonly NodeRecord[]): boolean {
  const [start, end] = rangeOf(call);
  let cursor = start;
  let outside = '';
  for (const [from, to] of handlers.map(rangeOf).toSorted((a, b) => a[0] - b[0])) {
    outside += scan.text.slice(cursor, from);
    cursor = to;
  }
  outside += scan.text.slice(cursor, end);
  return outside.includes('/*') || outside.includes('//');
}

function valueOf(subject: string, decided: Representation): string {
  return decided === 'plain' ? subject : `${subject}.value`;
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

function matchText(
  scan: Scan,
  call: NodeRecord,
  parts: MatchParts,
  decided: Representation,
  name: string,
): string | undefined {
  const noneValue = parts.onNone['value'];
  const someValue = parts.onSome['value'];
  if (!isRecord(noneValue) || !isRecord(someValue)) return undefined;
  const none = noneText(noneValue, scan);
  const some = someText(someValue, scan, name, valueOf(name, decided));
  const handlers = [parts.onNone, parts.onSome];
  if (none === undefined || some === undefined || commentOutside(scan, call, handlers)) {
    return undefined;
  }
  const test = decided === 'plain' ? `${name} === undefined` : `${name}.kind === 'none'`;
  return `${test} ? ${none} : ${some}`;
}

export function matchFinding(scan: Scan, call: NodeRecord): Finding {
  const parts = matchParts(scan, call);
  if (parts === undefined) return shape(call);
  if (scan.typed === undefined) return needsTypes(call);
  const decided = representationOfOperand(scan, parts.subject);
  if (decided === 'undecided') return undecidedRepresentation(call);
  const name = identifierName(parts.subject) ?? '';
  const text = matchText(scan, call, parts, decided, name);
  return text === undefined
    ? shape(call)
    : { node: call, messageId: 'autoMatch', edit: editOf(call, wrapInContext(call, text)) };
}

function operandText(scan: Scan, subject: NodeRecord): string {
  const text = textOf(scan, subject);
  const type = subject['type'];
  return type === 'Identifier' || type === 'MemberExpression' || type === 'CallExpression'
    ? text
    : `(${text})`;
}

function nullableSubject(scan: Scan, subject: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, subject);
  return (
    checker !== undefined && type !== undefined && optionValueCanBeNull(checker, type, scan.strict)
  );
}

function ternaryText(decided: Representation, name: string, fallback: string): string {
  return decided === 'plain'
    ? `${name} === undefined ? ${fallback} : ${name}`
    : `${name}.kind === 'some' ? ${name}.value : ${fallback}`;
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
  const text = ternaryText(decided, name, fallback);
  return { node: call, messageId: 'autoGetOrElse', edit: editOf(call, wrapInContext(call, text)) };
}

function fallbackOperand(fallback: NodeRecord, body: NodeRecord, scan: Scan): string {
  const text =
    fallback['type'] === 'Identifier' ? `${identifierName(fallback) ?? ''}()` : textOf(scan, body);
  return needsParensAsOperand(body) ? `(${text})` : text;
}

export function getOrElseFinding(scan: Scan, call: NodeRecord): Finding {
  const args = argumentsOf(call);
  const [subject, fallback] = args;
  if (args.length !== 2 || subject === undefined || fallback === undefined) return shape(call);
  const body = fallback['type'] === 'Identifier' ? fallback : plainArrowBody(fallback, 0);
  if (body === undefined) return shape(call);
  if (scan.typed === undefined) return needsTypes(call);
  const decided = representationOfOperand(scan, subject);
  if (decided === 'undecided') return undecidedRepresentation(call);
  const fallbackText = fallbackOperand(fallback, body, scan);
  if (decided === 'plain' && !nullableSubject(scan, subject)) {
    const text = `${operandText(scan, subject)} ?? ${fallbackText}`;
    return {
      node: call,
      messageId: 'autoGetOrElse',
      edit: editOf(call, wrapInContext(call, text)),
    };
  }
  return ternaryGetOrElse(scan, call, subject, decided, fallbackText);
}
