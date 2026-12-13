import type { Context } from '@oxlint/plugins';
import type { Type, TypeChecker } from 'typescript';
import { asNode, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { getTypedServices } from '../../kit/typed.ts';
import type { TypedServices } from '../../kit/typed.ts';

export interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Finding {
  readonly node: NodeRecord;
  readonly messageId: string;
  readonly edit?: Edit;
  readonly truthiness?: true;
}

export interface Scan {
  readonly text: string;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly typed: TypedServices | undefined;
  readonly strict: boolean;
  readonly reassigned: ReadonlySet<string>;
  readonly findings: Finding[];
}

export function scanOf(
  context: Context,
  bindings: ReadonlyMap<string, EffectBinding>,
  reassigned: ReadonlySet<string>,
): Scan {
  const typed = getTypedServices(context);
  const options = typed?.program.getCompilerOptions();
  const strict = (options?.strictNullChecks ?? options?.strict) === true;
  return { text: context.sourceCode.text, bindings, typed, strict, reassigned, findings: [] };
}

export function textOf(scan: Scan, node: NodeRecord): string {
  const [start, end] = rangeOf(node);
  return scan.text.slice(start, end);
}

export function editOf(node: NodeRecord, text: string): Edit {
  const [start, end] = rangeOf(node);
  return { start, end, text };
}

export function renderEdits(scan: Scan, node: NodeRecord, edits: readonly Edit[]): string {
  const [start, end] = rangeOf(node);
  let cursor = start;
  let out = '';
  for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
    out += scan.text.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return out + scan.text.slice(cursor, end);
}

export function checkerOf(scan: Scan): TypeChecker | undefined {
  return scan.typed?.checker;
}

export function typeOfNode(scan: Scan, node: NodeRecord): Type | undefined {
  const services = scan.typed;
  if (services === undefined) return undefined;
  const tsNode = services.toTsNode(asNode(node));
  const symbol =
    node['type'] === 'Identifier' ? services.checker.getSymbolAtLocation(tsNode) : undefined;
  return symbol === undefined
    ? services.checker.getTypeAtLocation(tsNode)
    : services.checker.getTypeOfSymbol(symbol);
}

export function isStableSubject(scan: Scan, node: NodeRecord): boolean {
  const name = node['name'];
  return node['type'] === 'Identifier' && typeof name === 'string' && !scan.reassigned.has(name);
}

export function needsParensAsOperand(node: NodeRecord): boolean {
  const type = node['type'];
  return (
    type === 'LogicalExpression' ||
    type === 'ConditionalExpression' ||
    type === 'AssignmentExpression' ||
    type === 'SequenceExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

function wrapsInParent(node: NodeRecord, parent: NodeRecord): boolean {
  const type = parent['type'];
  if (type === 'UnaryExpression' || type === 'BinaryExpression' || type === 'LogicalExpression') {
    return true;
  }
  if (type === 'MemberExpression') return parent['object'] === node;
  if (type === 'CallExpression') return parent['callee'] === node;
  return type === 'ConditionalExpression' && parent['test'] === node;
}

export function wrapInContext(node: NodeRecord, text: string): string {
  const parent = parentOf(node);
  return parent !== undefined && wrapsInParent(node, parent) ? `(${text})` : text;
}
