import type { Fix, Fixer } from '@oxlint/plugins';
import type { Scope } from '@oxlint/plugins';
import { isRecord, parentOf, rangeOf, span } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  contextAccessOf,
  emptyParens,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
} from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';

/** Where the run signal comes from at a call, and what a suggestion must add to make it reachable. */
export interface SignalPlace {
  /** How the signal is written at the call: `signal`, `sig`, `ctx.signal`. */
  readonly valueText: string;
  /** Edits that bring the signal into the function; empty when it is already there. */
  readonly edits: (fixer: Fixer) => readonly Fix[];
  /** Name that must not be declared between the call and the place (or in the place when it is added). */
  readonly guardName: string;
  /** True when the signal is added to the place, so the place itself must not declare `guardName`. */
  readonly adds: boolean;
}

const NO_EDITS = (): readonly Fix[] => [];

/** Nearest enclosing function (any depth) that is an op body or an airlock callback. */
export function placeFunction(
  node: NodeRecord,
  names: CoreNames,
  wrappers: ReadonlySet<string>,
): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (
      isFunctionNode(current) &&
      (isOpBody(current, names) || isAirlockCallback(current, names, wrappers))
    ) {
      return current;
    }
    current = parentOf(current);
  }
  return undefined;
}

function opBodyPlace(fn: NodeRecord, sourceText: string): SignalPlace | undefined {
  const present = contextAccessOf(fn, 'signal');
  if (present !== undefined) {
    return { valueText: present.text, edits: NO_EDITS, guardName: present.name, adds: false };
  }
  const params = fn['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  if (first === undefined) {
    const parens = emptyParens(fn, sourceText);
    if (parens === undefined) return undefined;
    return {
      valueText: 'signal',
      edits: (fixer) => [fixer.replaceTextRange(parens, '({ signal })')],
      guardName: 'signal',
      adds: true,
    };
  }
  if (!isRecord(first) || first['type'] !== 'ObjectPattern') return undefined;
  const properties = Array.isArray(first['properties'])
    ? (first['properties'] as readonly NodeRecord[])
    : [];
  const last = properties[properties.length - 1];
  const edit = (fixer: Fixer): readonly Fix[] => {
    if (last === undefined) return [fixer.replaceTextRange(span(first), '{ signal }')];
    if (last['type'] === 'RestElement')
      return [fixer.insertTextBeforeRange(span(last), 'signal, ')];
    return [fixer.insertTextAfterRange(span(last), ', signal')];
  };
  return { valueText: 'signal', edits: edit, guardName: 'signal', adds: true };
}

function airlockPlace(fn: NodeRecord, sourceText: string): SignalPlace | undefined {
  const params = fn['params'];
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  if (first === undefined) {
    const parens = emptyParens(fn, sourceText);
    if (parens === undefined) return undefined;
    return {
      valueText: 'signal',
      edits: (fixer) => [fixer.replaceTextRange(parens, '(signal)')],
      guardName: 'signal',
      adds: true,
    };
  }
  if (!isRecord(first) || first['type'] !== 'Identifier') return undefined;
  const name = String(first['name']);
  return { valueText: name, edits: NO_EDITS, guardName: name, adds: false };
}

/** The signal source of a place function, or undefined when its parameters have a shape the rule does not edit. */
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

/**
 * True when `name` is declared in a scope between the call and the place function (the place's own scope
 * included when `includePlace` is set), which would shadow the signal.
 */
export function isShadowed(
  scope: Scope | null,
  place: NodeRecord,
  name: string,
  includePlace: boolean,
): boolean {
  let current = scope;
  while (current !== null) {
    const block = current.block as unknown as NodeRecord;
    if (sameNode(block, place)) return includePlace && current.set.has(name);
    if (current.set.has(name)) return true;
    current = current.upper;
  }
  return false;
}
