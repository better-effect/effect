import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, literalOf, nodesOf, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

export function declaredLiteral(signature: NodeRecord): string | undefined {
  const annotation = signature['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSLiteralType') return undefined;
  return stringTextOf(type['literal']);
}

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);

function isIgnoredText(text: string | undefined, ignored: readonly string[]): boolean {
  return text !== undefined && ignored.includes(text);
}

function isIgnoredComparison(
  parent: NodeRecord,
  self: NodeRecord,
  ignored: readonly string[],
): boolean {
  if (parent['type'] !== 'BinaryExpression' || !COMPARISONS.has(String(parent['operator']))) {
    return false;
  }
  const other = parent['left'] === self ? parent['right'] : parent['left'];
  return isIgnoredText(literalOf(other), ignored);
}

function isIgnoredSwitch(
  parent: NodeRecord,
  self: NodeRecord,
  ignored: readonly string[],
): boolean {
  if (parent['type'] !== 'SwitchStatement' || parent['discriminant'] !== self) return false;
  const cases = parent['cases'];
  return (
    Array.isArray(cases) &&
    nodesOf(cases).some((clause) => isIgnoredText(literalOf(clause['test']), ignored))
  );
}

export function isIgnoredRead(member: NodeRecord, ignored: readonly string[]): boolean {
  const chain = parentOf(member);
  if (chain === undefined) return false;
  const isChain = chain['type'] === 'ChainExpression';
  const parent = isChain ? parentOf(chain) : chain;
  const self = isChain ? chain : member;
  if (parent === undefined) return false;
  return isIgnoredComparison(parent, self, ignored) || isIgnoredSwitch(parent, self, ignored);
}

function sourceOf(statement: unknown): string | undefined {
  if (!isRecord(statement)) return undefined;
  const source = statement['source'];
  return isRecord(source) && typeof source['value'] === 'string' ? source['value'] : undefined;
}

export function touchesEffect(program: Node): boolean {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return false;
  return listOf(body).some((statement) => {
    const source = sourceOf(statement);
    return (
      source !== undefined &&
      (source === 'effect' || source.startsWith('effect/') || source.startsWith('@effect/'))
    );
  });
}
