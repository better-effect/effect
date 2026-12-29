import { identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  copiedRepresentation,
  isKnownAbsent,
  isNarrowedByRewrite,
  isProvenAbsent,
  isProvenPresent,
  isWidenedByCall,
} from './absence.ts';
import { editOf, isStableSubject, textOf, variableAtName } from './representation.ts';
import type { Edit, Finding, Representation, Scan } from './representation.ts';
import {
  argumentsOf,
  commentOutside,
  decidedOperand,
  hasSpread,
  noneText,
  plainArrowBody,
  shape,
} from './rewrites.ts';

export type ThrowMember = 'getOrThrow' | 'getOrThrowWith';

interface Thrown {
  readonly text: string;
  readonly sources: readonly NodeRecord[];
}

interface ThrowParts {
  readonly statement: NodeRecord;
  readonly subject: NodeRecord;
  readonly name: string;
  readonly thrown: string;
}

const STATEMENT_LISTS: ReadonlySet<string> = new Set([
  'Program',
  'BlockStatement',
  'StaticBlock',
  'SwitchCase',
  'TSModuleBlock',
]);

export function isThrowMember(member: string): member is ThrowMember {
  return member === 'getOrThrow' || member === 'getOrThrowWith';
}

function declarationOf(call: NodeRecord): NodeRecord | undefined {
  const declarator = parentOf(call);
  if (declarator?.['type'] !== 'VariableDeclarator') return undefined;
  const declaration = parentOf(declarator);
  const kind = declaration?.['kind'];
  const single = nodesOf(declaration?.['declarations']).length === 1;
  return single && (kind === 'const' || kind === 'let') ? declaration : undefined;
}

function statementOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  const type = parent?.['type'];
  const direct = type === 'ExpressionStatement' || type === 'ReturnStatement';
  const statement = direct ? parent : declarationOf(call);
  const list = statement === undefined ? undefined : parentOf(statement);
  return STATEMENT_LISTS.has(String(list?.['type'])) ? statement : undefined;
}

function subjectOf(scan: Scan, call: NodeRecord, member: ThrowMember): NodeRecord | undefined {
  const args = argumentsOf(call);
  const [subject] = args;
  const arity = member === 'getOrThrow' ? 1 : 2;
  if (subject === undefined || args.length !== arity || hasSpread(args)) return undefined;
  return isStableSubject(scan, subject) ? subject : undefined;
}

function isNameHidden(scan: Scan, call: NodeRecord, name: string): boolean {
  return (variableAtName(scan, call, name)?.defs.length ?? 0) > 0;
}

function defaultThrown(scan: Scan, call: NodeRecord, name: string): Thrown | undefined {
  if (isNameHidden(scan, call, 'Error')) return undefined;
  return { text: `new Error('${name} is missing')`, sources: [] };
}

function isTypedArrow(handler: NodeRecord): boolean {
  return isRecord(handler['typeParameters']) || isRecord(handler['returnType']);
}

function thrownOf(scan: Scan, call: NodeRecord, name: string): Thrown | undefined {
  const [, handler] = argumentsOf(call);
  if (handler === undefined) return defaultThrown(scan, call, name);
  const source = handler['type'] === 'Identifier' ? handler : plainArrowBody(handler, 0);
  if (source === undefined) return undefined;
  if (isTypedArrow(handler)) return { text: `(${textOf(scan, handler)})()`, sources: [handler] };
  const text = noneText(handler, scan);
  return text === undefined ? undefined : { text, sources: [source] };
}

function throwParts(scan: Scan, call: NodeRecord, member: ThrowMember): ThrowParts | undefined {
  const subject = subjectOf(scan, call, member);
  const statement = statementOf(call);
  if (subject === undefined || statement === undefined) return undefined;
  const name = identifierName(subject) ?? '';
  const thrown = thrownOf(scan, call, name);
  if (thrown === undefined) return undefined;
  const edited = statement['type'] === 'ExpressionStatement' ? statement : call;
  return commentOutside(scan, edited, [subject, ...thrown.sources])
    ? undefined
    : { statement, subject, name, thrown: thrown.text };
}

function separatorAt(scan: Scan, start: number): string {
  const lead = scan.text.slice(scan.text.lastIndexOf('\n', start - 1) + 1, start);
  return lead.trim() === '' ? `\n${lead}` : ' ';
}

function testText(scan: Scan, call: NodeRecord, name: string, plain: boolean): string {
  if (!plain) return `${name}.kind !== 'some'`;
  return `${name} === ${isNameHidden(scan, call, 'undefined') ? 'void 0' : 'undefined'}`;
}

function editFor(scan: Scan, call: NodeRecord, parts: ThrowParts, decided: Representation): Edit {
  const { name, statement, thrown } = parts;
  const plain = decided === 'plain';
  const guard = `if (${testText(scan, call, name, plain)}) throw ${thrown};`;
  if (statement['type'] === 'ExpressionStatement') return editOf(statement, guard);
  const [start] = rangeOf(statement);
  const [callStart, end] = rangeOf(call);
  const before = scan.text.slice(start, callStart);
  const value = plain ? name : `${name}.value`;
  return { start, end, text: `${guard}${separatorAt(scan, start)}${before}${value}` };
}

function heldFinding(call: NodeRecord): Finding {
  return { ...shape(call), holdsEdits: true };
}

function decidedSubject(
  scan: Scan,
  call: NodeRecord,
  subject: NodeRecord,
): 'plain' | 'union' | Finding {
  const decided = decidedOperand(scan, call, subject);
  if (typeof decided === 'string' || decided.messageId !== 'fallbackRepresentation') return decided;
  if (isProvenAbsent(scan, subject)) return heldFinding(call);
  const copied = copiedRepresentation(scan, subject);
  if (copied !== undefined) return copied;
  return isProvenPresent(scan, subject) ? { ...decided, holdsEdits: true } : decided;
}

function isHeld(
  scan: Scan,
  call: NodeRecord,
  parts: ThrowParts,
  decided: 'plain' | 'union',
): boolean {
  const declares = parts.statement['type'] === 'VariableDeclaration';
  if (declares && isNarrowedByRewrite(scan, call, parts.subject, decided)) return true;
  const returns = parts.statement['type'] === 'ReturnStatement';
  if (returns && isWidenedByCall(scan, call, parts.subject)) return true;
  return isKnownAbsent(scan, parts.subject);
}

export function throwFinding(scan: Scan, call: NodeRecord, member: ThrowMember): Finding {
  const parts = throwParts(scan, call, member);
  if (parts === undefined) return shape(call);
  const decided = decidedSubject(scan, call, parts.subject);
  if (typeof decided !== 'string') return decided;
  if (isHeld(scan, call, parts, decided)) return heldFinding(call);
  const edit = editFor(scan, call, parts, decided);
  return { node: call, messageId: 'autoGetOrThrow', edit };
}
