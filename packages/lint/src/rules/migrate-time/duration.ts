import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scaled } from '../../kit/duration.ts';
import {
  CONSTRUCTOR_UNIT_MS,
  durationTextToMs,
  formatMilliseconds,
} from '../../kit/duration-grammar.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import type { EffectBinding, EffectMember } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the generated helper that reads duration text at run time. */
export const PARSE_DURATION_NAME = 'parseDurationMs';

/** Milliseconds source text of a duration expression, and whether it goes through the generated parser. */
export interface DurationText {
  readonly text: string;
  readonly parsed: boolean;
}

/** Resolved `effect` module member of an identifier, member expression or qualified name; undefined for other nodes. */
export function memberOf(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return undefined;
  }
  return resolveEffectMember(asNode(node), bindings);
}

/** Milliseconds text of `Duration.zero` or `Duration.infinity`; undefined for other members. */
function constantToMs(node: NodeRecord, bindings: Bindings): string | undefined {
  const use = memberOf(node, bindings);
  if (use?.module !== 'Duration') return undefined;
  if (use.member === 'zero') return '0';
  return use.member === 'infinity' ? 'Infinity' : undefined;
}

/** Milliseconds per unit of a `Duration.<unit>(...)` constructor callee; undefined for any other callee. */
function unitMultiplier(call: NodeRecord, bindings: Bindings): number | undefined {
  const use = memberOf(call['callee'], bindings);
  return use?.module === 'Duration' ? CONSTRUCTOR_UNIT_MS[use.member] : undefined;
}

/** The only argument of a call when it is a plain expression; undefined for no, several or a spread argument. */
function plainOperand(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  const operand: unknown = Array.isArray(args) && args.length === 1 ? args[0] : undefined;
  return isRecord(operand) && operand['type'] !== 'SpreadElement' ? operand : undefined;
}

/** Milliseconds text of a `Duration.<unit>(n)` constructor call; undefined for other calls. */
function unitCallToMs(
  node: NodeRecord,
  bindings: Bindings,
  sourceCode: SourceCode,
): string | undefined {
  const multiplier = unitMultiplier(node, bindings);
  const operand = plainOperand(node);
  if (multiplier === undefined || operand === undefined) return undefined;
  return scaled(operand, multiplier, sourceCode);
}

/**
 * True for a `Duration.<unit>(...)` constructor call whose arguments are not one plain expression (none, several or a
 * spread): the number of milliseconds cannot be read from it (T-1375).
 */
export function isUnreadableUnitCall(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] !== 'CallExpression') return false;
  return unitMultiplier(node, bindings) !== undefined && plainOperand(node) === undefined;
}

/** Milliseconds text of a `Duration.<unit>(n)` constructor call, `Duration.zero` or `Duration.infinity`; undefined for other members. */
export function constructorToMs(
  node: NodeRecord,
  bindings: Bindings,
  sourceCode: SourceCode,
): string | undefined {
  if (node['type'] === 'MemberExpression') return constantToMs(node, bindings);
  return node['type'] === 'CallExpression' ? unitCallToMs(node, bindings, sourceCode) : undefined;
}

/** True for a migrated op call `op(...)(fn)`: an op, never a number of milliseconds. */
function isOpCall(node: NodeRecord): boolean {
  const callee = node['callee'];
  const inner =
    isRecord(callee) && callee['type'] === 'CallExpression' ? callee['callee'] : undefined;
  return node['type'] === 'CallExpression' && isRecord(inner) && isEmitted(inner['name'], 'op');
}

/**
 * True for an argument that is not a duration (called only after `constructorToMs` returned undefined): a migrated op,
 * or any `effect` member reference or call except `Duration.toMillis(d)`, whose inner rewrite leaves milliseconds.
 * `Duration.toMillis` without a call is a function, `Effect.sleep(10)` is an effect (T-1375).
 */
function isNotDuration(node: NodeRecord, bindings: Bindings): boolean {
  if (isOpCall(node)) return true;
  const isCall = node['type'] === 'CallExpression';
  const use = memberOf(isCall ? node['callee'] : node, bindings);
  if (use === undefined) return false;
  return !isCall || use.module !== 'Duration' || use.member !== 'toMillis';
}

/**
 * Milliseconds text of a duration argument. Literal text of the grammar is folded; any other text (a compound or
 * unknown literal, a template) goes through `parseDurationMs`; a constructor is converted; every other expression
 * already holds milliseconds once its inner durations are migrated and is kept as written. Undefined for a `Duration`
 * member without a rewrite and for any other value that is not a duration (an effect, an op, a function reference).
 */
export function durationArgument(
  node: NodeRecord,
  bindings: Bindings,
  sourceCode: SourceCode,
): DurationText | undefined {
  const type = node['type'];
  if (type === 'Literal' && typeof node['value'] === 'string') {
    const ms = durationTextToMs(node['value']);
    return ms === undefined
      ? { text: `${PARSE_DURATION_NAME}(${sourceCode.getText(asNode(node))})`, parsed: true }
      : { text: formatMilliseconds(ms), parsed: false };
  }
  if (type === 'TemplateLiteral') {
    return { text: `${PARSE_DURATION_NAME}(${sourceCode.getText(asNode(node))})`, parsed: true };
  }
  const converted = constructorToMs(node, bindings, sourceCode);
  if (converted !== undefined) return { text: converted, parsed: false };
  if (isNotDuration(node, bindings)) return undefined;
  return { text: sourceCode.getText(asNode(node)), parsed: false };
}
