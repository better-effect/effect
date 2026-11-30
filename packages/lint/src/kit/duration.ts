import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';

/** Milliseconds per unit of the constructors and string units that are accepted. */
export const DURATION_UNIT_MS: Readonly<Record<string, number>> = {
  millis: 1,
  seconds: 1_000,
  minutes: 60_000,
  hours: 3_600_000,
};

const STRING_FORM = /^(\d+) (millis|seconds?|minutes?)$/;
const SIMPLE_OPERAND = new Set([
  'Identifier',
  'Literal',
  'MemberExpression',
  'CallExpression',
  'ThisExpression',
]);

/** Number as source text with `_` thousands separators from 1_000 (integers only). */
export function formatNumber(value: number): string {
  const digits = String(value);
  return Number.isInteger(value) && value >= 1_000
    ? digits.replace(/\B(?=(\d{3})+$)/g, '_')
    : digits;
}

function unitKey(unit: string): string {
  return unit === 'millis' ? unit : unit.endsWith('s') ? unit : `${unit}s`;
}

/** Source text of `operand * multiplier`: literals are folded, complex operands parenthesised. */
export function scaled(operand: NodeRecord, multiplier: number, sourceCode: SourceCode): string {
  const text = sourceCode.getText(asNode(operand));
  if (multiplier === 1) return text;
  if (operand['type'] === 'Literal' && typeof operand['value'] === 'number') {
    const folded = operand['value'] * multiplier;
    if (Number.isInteger(folded)) return formatNumber(folded);
  }
  const wrapped = SIMPLE_OPERAND.has(String(operand['type'])) ? text : `(${text})`;
  return `${wrapped} * ${formatNumber(multiplier)}`;
}

const TEMPLATE_UNIT = /^ (millis|seconds?|minutes?)$/;

function cookedOf(quasi: unknown): unknown {
  const value = isRecord(quasi) ? quasi['value'] : undefined;
  return isRecord(value) ? value['cooked'] : undefined;
}

/** `${expr} <unit>` template (not part of `durationToMs`, opt-in for callers that accept it): the expression scaled to milliseconds, or undefined for any other template. */
export function templateToMs(record: NodeRecord, sourceCode: SourceCode): string | undefined {
  const quasis = record['quasis'];
  const expressions = record['expressions'];
  if (!Array.isArray(quasis) || !Array.isArray(expressions) || expressions.length !== 1) {
    return undefined;
  }
  const head = cookedOf(quasis[0]);
  const tail = cookedOf(quasis[1]);
  const expression: unknown = expressions[0];
  if (!isRecord(expression) || head !== '' || typeof tail !== 'string') return undefined;
  const unit = TEMPLATE_UNIT.exec(tail)?.[1];
  const multiplier = unit === undefined ? undefined : DURATION_UNIT_MS[unitKey(unit)];
  return multiplier === undefined ? undefined : scaled(expression, multiplier, sourceCode);
}

function literalToMs(value: unknown, node: Node, sourceCode: SourceCode): string | undefined {
  if (typeof value === 'number') return sourceCode.getText(node);
  if (typeof value !== 'string') return undefined;
  const match = STRING_FORM.exec(value);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || unit === undefined) return undefined;
  const multiplier = DURATION_UNIT_MS[unitKey(unit)];
  return multiplier === undefined ? undefined : formatNumber(Number(amount) * multiplier);
}

function constructorCallToMs(
  record: NodeRecord,
  callee: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
  sourceCode: SourceCode,
): string | undefined {
  const resolved = resolveEffectMember(asNode(callee), bindings);
  const args = record['arguments'];
  if (resolved?.module !== 'Duration' || !Array.isArray(args) || args.length !== 1) {
    return undefined;
  }
  const multiplier = DURATION_UNIT_MS[resolved.member];
  const operand: unknown = args[0];
  if (multiplier === undefined || !isRecord(operand) || operand['type'] === 'SpreadElement') {
    return undefined;
  }
  return scaled(operand, multiplier, sourceCode);
}

/**
 * Converts a duration expression to milliseconds source text, or undefined when the form is not supported.
 * Accepts `Duration.millis|seconds|minutes|hours|zero`, numeric literals and `'<int> millis|seconds|minutes'` strings.
 * A constructor call converts only with exactly one non-spread argument; callers fall back on undefined.
 */
export function durationToMs(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
  sourceCode: SourceCode,
): string | undefined {
  const record = asRecord(node);
  if (record['type'] === 'Literal') return literalToMs(record['value'], node, sourceCode);
  if (record['type'] === 'MemberExpression') {
    const resolved = resolveEffectMember(node, bindings);
    return resolved?.module === 'Duration' && resolved.member === 'zero' ? '0' : undefined;
  }
  const callee = record['callee'];
  if (record['type'] === 'CallExpression' && isRecord(callee)) {
    return constructorCallToMs(record, callee, bindings, sourceCode);
  }
  return undefined;
}
