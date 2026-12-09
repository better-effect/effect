import { isArray } from '@better-effect/kernel/guards';
import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, literalOf, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** The string literal a property signature declares as its type, or undefined. */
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

/** True when `parent` compares `self` with a literal in `ignored`. */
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

/** True when `parent` is a switch on `self` with a case literal in `ignored`. */
function isIgnoredSwitch(
  parent: NodeRecord,
  self: NodeRecord,
  ignored: readonly string[],
): boolean {
  if (parent['type'] !== 'SwitchStatement' || parent['discriminant'] !== self) return false;
  const cases = parent['cases'];
  return (
    Array.isArray(cases) &&
    (cases as readonly NodeRecord[]).some((clause) =>
      isIgnoredText(literalOf(clause['test']), ignored),
    )
  );
}

/** True when a tag read is compared with a literal in `ignored`, or is the discriminant of a switch with such a case. */
export function isIgnoredRead(member: NodeRecord, ignored: readonly string[]): boolean {
  const chain = parentOf(member);
  const isChain = chain !== undefined && chain['type'] === 'ChainExpression';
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

/** True when the file imports, or re-exports from, `effect`, `effect/*` or `@effect/*`. */
export function touchesEffect(program: Node): boolean {
  const body = asRecord(program)['body'];
  if (!isArray(body)) return false;
  return body.some((statement) => {
    const source = sourceOf(statement);
    return (
      source !== undefined &&
      (source === 'effect' || source.startsWith('effect/') || source.startsWith('@effect/'))
    );
  });
}
