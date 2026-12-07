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

export const PARSE_DURATION_NAME = 'parseDurationMs';

export interface DurationText {
  readonly text: string;
  readonly parsed: boolean;
}

export function memberOf(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return undefined;
  }
  return resolveEffectMember(asNode(node), bindings);
}

function constantToMs(node: NodeRecord, bindings: Bindings): string | undefined {
  const use = memberOf(node, bindings);
  if (use?.module !== 'Duration') return undefined;
  if (use.member === 'zero') return '0';
  return use.member === 'infinity' ? 'Infinity' : undefined;
}

function unitMultiplier(call: NodeRecord, bindings: Bindings): number | undefined {
  const use = memberOf(call['callee'], bindings);
  return use?.module === 'Duration' ? CONSTRUCTOR_UNIT_MS[use.member] : undefined;
}

function plainOperand(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  const operand: unknown = Array.isArray(args) && args.length === 1 ? args[0] : undefined;
  return isRecord(operand) && operand['type'] !== 'SpreadElement' ? operand : undefined;
}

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

export function isUnreadableUnitCall(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] !== 'CallExpression') return false;
  return unitMultiplier(node, bindings) !== undefined && plainOperand(node) === undefined;
}

export function constructorToMs(
  node: NodeRecord,
  bindings: Bindings,
  sourceCode: SourceCode,
): string | undefined {
  if (node['type'] === 'MemberExpression') return constantToMs(node, bindings);
  return node['type'] === 'CallExpression' ? unitCallToMs(node, bindings, sourceCode) : undefined;
}

function isOpCall(node: NodeRecord): boolean {
  const callee = node['callee'];
  const inner =
    isRecord(callee) && callee['type'] === 'CallExpression' ? callee['callee'] : undefined;
  return node['type'] === 'CallExpression' && isRecord(inner) && isEmitted(inner['name'], 'op');
}

function isNotDuration(node: NodeRecord, bindings: Bindings): boolean {
  if (isOpCall(node)) return true;
  const isCall = node['type'] === 'CallExpression';
  const use = memberOf(isCall ? node['callee'] : node, bindings);
  if (use === undefined) return false;
  return !isCall || use.module !== 'Duration' || use.member !== 'toMillis';
}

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
