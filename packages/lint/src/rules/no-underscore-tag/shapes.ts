import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** The discriminant key this rule hunts. */
export const UNDERSCORE_TAG = '_tag';

/** True for a key node (identifier or string literal) that spells `_tag`. */
export function isTagKey(key: unknown, computed: unknown): boolean {
  if (!isRecord(key)) return false;
  if (key['type'] === 'Identifier') return computed !== true && key['name'] === UNDERSCORE_TAG;
  return key['type'] === 'Literal' && key['value'] === UNDERSCORE_TAG;
}

/** The string literal an expression stands for, looking through `as const` and `satisfies`. */
export function literalOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'TSAsExpression' || node['type'] === 'TSSatisfiesExpression') {
    return literalOf(node['expression']);
  }
  return stringTextOf(node);
}

/** The string literal a property signature declares as its type, or undefined. */
export function declaredLiteral(signature: NodeRecord): string | undefined {
  const annotation = signature['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSLiteralType') return undefined;
  return stringTextOf(type['literal']);
}

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);

/** True when a tag read is compared with a literal in `ignored`, or is the discriminant of a switch with such a case. */
export function isIgnoredRead(member: NodeRecord, ignored: readonly string[]): boolean {
  const chain = parentOf(member);
  const parent =
    chain !== undefined && chain['type'] === 'ChainExpression' ? parentOf(chain) : chain;
  const self = chain !== undefined && chain['type'] === 'ChainExpression' ? chain : member;
  if (parent === undefined) return false;
  if (parent['type'] === 'BinaryExpression' && COMPARISONS.has(String(parent['operator']))) {
    const other = parent['left'] === self ? parent['right'] : parent['left'];
    const text = literalOf(other);
    return text !== undefined && ignored.includes(text);
  }
  if (parent['type'] === 'SwitchStatement' && parent['discriminant'] === self) {
    const cases = parent['cases'];
    return (
      Array.isArray(cases) &&
      (cases as readonly NodeRecord[]).some((clause) => {
        const text = literalOf(clause['test']);
        return text !== undefined && ignored.includes(text);
      })
    );
  }
  return false;
}

function sourceOf(statement: unknown): string | undefined {
  if (!isRecord(statement)) return undefined;
  const source = statement['source'];
  return isRecord(source) && typeof source['value'] === 'string' ? source['value'] : undefined;
}

/** True when the file imports, or re-exports from, `effect`, `effect/*` or `@effect/*`. */
export function touchesEffect(program: Node): boolean {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return false;
  return (body as readonly unknown[]).some((statement) => {
    const source = sourceOf(statement);
    return (
      source !== undefined &&
      (source === 'effect' || source.startsWith('effect/') || source.startsWith('@effect/'))
    );
  });
}
