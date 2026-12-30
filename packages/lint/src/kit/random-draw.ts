import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, nodesOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { effectMemberOf } from './call-shapes.ts';
import type { EffectBinding } from './effect-bindings.ts';
import { scopeAt, visibleVariable } from './node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DrawText = (draw: string) => string;
type RangeText = (draw: string, min: Bound, max: Bound) => string | undefined;

interface DrawFile {
  readonly bindings: Bindings;
  readonly sourceCode: SourceCode;
}

interface Bound {
  readonly text: string;
  readonly value: number | undefined;
}

interface RandomUse {
  readonly called: boolean;
  readonly member: string;
}

const WRITTEN_GLOBALS: readonly string[] = Object.freeze(['Math', 'Number']);

const VALUE_DRAWS: ReadonlyMap<string, DrawText> = new Map<string, DrawText>([
  ['next', (draw) => draw],
  ['nextBoolean', (draw) => `${draw} > 0.5`],
  ['nextInt', (draw) => `Math.floor(${draw} * Number.MAX_SAFE_INTEGER)`],
]);

function spanText(min: Bound, max: Bound, extra: number): string | undefined {
  if (min.value === undefined || max.value === undefined) {
    return `(${max.text} - ${min.text}${extra === 0 ? '' : ` + ${String(extra)}`})`;
  }
  const span = max.value - min.value + extra;
  return span > 0 && Number.isSafeInteger(span) ? String(span) : undefined;
}

function plusMin(text: string, min: Bound): string {
  return min.value === 0 ? text : `${text} + ${min.text}`;
}

function betweenText(draw: string, min: Bound, max: Bound): string | undefined {
  const span = spanText(min, max, 0);
  if (span === undefined) return undefined;
  return min.value === 0 ? `${draw} * ${span}` : `${min.text} + ${draw} * ${span}`;
}

function intBetweenText(draw: string, min: Bound, max: Bound): string | undefined {
  const span = spanText(min, max, 1);
  return span === undefined ? undefined : plusMin(`Math.floor(${draw} * ${span})`, min);
}

const RANGE_DRAWS: ReadonlyMap<string, RangeText> = new Map<string, RangeText>([
  ['nextBetween', betweenText],
  ['nextIntBetween', intBetweenText],
]);

function numberValue(node: unknown): number | undefined {
  if (!isRecord(node) || node['type'] !== 'Literal') return undefined;
  return typeof node['value'] === 'number' ? node['value'] : undefined;
}

function literalNumber(node: NodeRecord): number | undefined {
  if (node['type'] !== 'UnaryExpression' || node['operator'] !== '-') return numberValue(node);
  const value = numberValue(node['argument']);
  return value === undefined ? undefined : -value;
}

function boundOf(node: NodeRecord, draw: string): Bound | undefined {
  const name = identifierName(node);
  if (draw === `${name ?? ''}()`) return undefined;
  if (name !== undefined) return { text: name, value: undefined };
  const value = literalNumber(node);
  return Number.isSafeInteger(value) ? { text: String(value), value } : undefined;
}

function randomUseOf(node: NodeRecord, bindings: Bindings): RandomUse | undefined {
  const called = node['type'] === 'CallExpression';
  const used = effectMemberOf(called ? node['callee'] : node, bindings);
  return used?.module === 'Random' ? { called, member: used.member } : undefined;
}

function drawText(node: NodeRecord, bindings: Bindings, draw: string): string | undefined {
  const used = randomUseOf(node, bindings);
  if (used === undefined) return undefined;
  if (!used.called) return VALUE_DRAWS.get(used.member)?.(draw);
  const args = nodesOf(node['arguments']);
  const [min, max] = args.map((arg) => boundOf(arg, draw));
  if (args.length !== 2 || min === undefined || max === undefined) return undefined;
  return RANGE_DRAWS.get(used.member)?.(draw, min, max);
}

function usesHiddenGlobal(node: NodeRecord, sourceCode: SourceCode, text: string): boolean {
  const scope = scopeAt(sourceCode, node);
  return WRITTEN_GLOBALS.some(
    (name) => text.includes(`${name}.`) && (visibleVariable(scope, name)?.defs.length ?? 0) > 0,
  );
}

export function randomDrawText(node: NodeRecord, file: DrawFile, draw: string): string | undefined {
  const text = drawText(node, file.bindings, draw);
  if (text === undefined || usesHiddenGlobal(node, file.sourceCode, text)) return undefined;
  return text;
}

export function isRandomDraw(node: NodeRecord, bindings: Bindings): boolean {
  const used = randomUseOf(node, bindings);
  if (used === undefined) return false;
  return VALUE_DRAWS.has(used.member) || (used.called && RANGE_DRAWS.has(used.member));
}
