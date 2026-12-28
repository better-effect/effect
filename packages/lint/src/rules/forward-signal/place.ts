import type { Fix, Fixer } from '@oxlint/plugins';
import type { Scope, SourceCode } from '@oxlint/plugins';
import { isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  contextAccessOf,
  emptyParens,
  hasUseStrictDirective,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
} from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { addToObjectPattern } from '../../kit/edits.ts';

export interface SignalPlace {
  readonly valueText: string;
  readonly edits: (fixer: Fixer) => readonly Fix[];
  readonly guardName: string;
  readonly adds: boolean;
  readonly writable: boolean;
}

export type AirlockCallee = (callee: NodeRecord) => boolean;

const NO_EDITS = (): readonly Fix[] => [];

function isCalledOnAirlock(fn: NodeRecord, isAirlockCallee: AirlockCallee): boolean {
  const call = parentOf(fn);
  if (call?.['type'] !== 'CallExpression') return false;
  const args = call['arguments'];
  const callee = call['callee'];
  return Array.isArray(args) && args[0] === fn && isRecord(callee) && isAirlockCallee(callee);
}

export function placeFunction(
  node: NodeRecord,
  sourceCode: SourceCode,
  names: CoreNames,
  isAirlockCallee: AirlockCallee,
): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (
      isFunctionNode(current) &&
      (isOpBody(current, names) ||
        isAirlockCallback(sourceCode, current, names) ||
        isCalledOnAirlock(current, isAirlockCallee))
    ) {
      return current;
    }
    current = parentOf(current);
  }
  return undefined;
}

function placeInEmptyParens(
  fn: NodeRecord,
  sourceText: string,
  parameters: string,
  writable: boolean,
): SignalPlace | undefined {
  const parens = emptyParens(fn, sourceText);
  if (parens === undefined) return undefined;
  return {
    valueText: 'signal',
    edits: (fixer) => [fixer.replaceTextRange(parens, parameters)],
    guardName: 'signal',
    adds: true,
    writable,
  };
}

function opBodyPlace(fn: NodeRecord, sourceText: string): SignalPlace | undefined {
  const present = contextAccessOf(fn, 'signal');
  if (present !== undefined) {
    return {
      valueText: present.text,
      edits: NO_EDITS,
      guardName: present.name,
      adds: false,
      writable: true,
    };
  }
  const params = fn['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  if (first === undefined) {
    return placeInEmptyParens(fn, sourceText, '({ signal })', !hasUseStrictDirective(fn));
  }
  if (!isRecord(first) || first['type'] !== 'ObjectPattern') return undefined;
  return {
    valueText: 'signal',
    edits: (fixer) => [addToObjectPattern(fixer, first, 'signal')],
    guardName: 'signal',
    adds: true,
    writable: true,
  };
}

function airlockPlace(fn: NodeRecord, sourceText: string): SignalPlace | undefined {
  const params = fn['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  if (first === undefined) return placeInEmptyParens(fn, sourceText, '(signal)', true);
  if (!isRecord(first) || first['type'] !== 'Identifier') return undefined;
  const name = String(first['name']);
  return { valueText: name, edits: NO_EDITS, guardName: name, adds: false, writable: true };
}

export function signalPlace(
  fn: NodeRecord,
  names: CoreNames,
  sourceText: string,
): SignalPlace | undefined {
  return isOpBody(fn, names) ? opBodyPlace(fn, sourceText) : airlockPlace(fn, sourceText);
}

function sameNode(a: NodeRecord, b: NodeRecord): boolean {
  const [aStart, aEnd] = rangeOf(a);
  const [bStart, bEnd] = rangeOf(b);
  return aStart === bStart && aEnd === bEnd;
}

export function isShadowed(
  scope: Scope | null,
  place: NodeRecord,
  name: string,
  includePlace: boolean,
): boolean {
  let current = scope;
  while (current !== null) {
    const block = current.block;
    if (isRecord(block) && sameNode(block, place)) return includePlace && current.set.has(name);
    if (current.set.has(name)) return true;
    current = current.upper;
  }
  return false;
}
