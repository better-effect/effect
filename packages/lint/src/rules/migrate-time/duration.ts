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

/** Milliseconds text of a `Duration.<unit>(n)` constructor call; undefined for other calls. */
function unitCallToMs(
  node: NodeRecord,
  bindings: Bindings,
  sourceCode: SourceCode,
): string | undefined {
  const use = memberOf(node['callee'], bindings);
  const args = node['arguments'];
  if (use?.module !== 'Duration' || !Array.isArray(args) || args.length !== 1) return undefined;
  const multiplier = CONSTRUCTOR_UNIT_MS[use.member];
  const operand: unknown = args[0];
  if (multiplier === undefined || !isRecord(operand)) return undefined;
  return scaled(operand, multiplier, sourceCode);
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

/** True for a `Duration` member use that `constructorToMs` did not convert (called only after it returned undefined). */
function isUnsupportedDuration(node: NodeRecord, bindings: Bindings): boolean {
  const target = node['type'] === 'CallExpression' ? node['callee'] : node;
  const use = memberOf(target, bindings);
  return use?.module === 'Duration' && use.member !== 'toMillis';
}

/**
 * Milliseconds text of a duration argument. Literal text of the grammar is folded; any other text (a compound or
 * unknown literal, a template) goes through `parseDurationMs`; a constructor is converted; every other expression
 * already holds milliseconds once its inner durations are migrated and is kept as written. Undefined for a `Duration`
 * member without a rewrite.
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
  if (isUnsupportedDuration(node, bindings)) return undefined;
  return { text: sourceCode.getText(asNode(node)), parsed: false };
}
