import type { SourceCode } from '@oxlint/plugins';
import { identifierName, parentOf, rangeOf } from '../../kit/ast.ts';
import { importRewriteEdits, nameUseOf } from '../../kit/import-kind.ts';
import type { SpecifierFate } from '../../kit/import-kind.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import type { Edit } from '../migrate-services/edits.ts';

function rootOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

/** Whether `node` is a `yield* name` operand inside `site`, which the generator rewrite replaces. */
function isReplacedYield(node: NodeRecord, site: readonly [number, number]): boolean {
  const start = rangeOf(node)[0];
  const parent = parentOf(node);
  return (
    start >= site[0] &&
    start < site[1] &&
    parent?.['type'] === 'YieldExpression' &&
    parent['argument'] === node
  );
}

/** The specifier of `name` in `statement` when it may become type-only: a plain named value specifier. */
function convertible(statement: NodeRecord, name: string): NodeRecord | undefined {
  if (statement['type'] !== 'ImportDeclaration' || statement['importKind'] === 'type')
    return undefined;
  const specifiers = statement['specifiers'] as readonly NodeRecord[];
  const target = specifiers.find((s) => identifierName(s['local']) === name);
  if (target === undefined || target['type'] !== 'ImportSpecifier') return undefined;
  return target['importKind'] === 'type' ? undefined : target;
}

/**
 * Edits that turn the imports of `names` type-only once the generator at `site` no longer reads them as values:
 * the only value uses left are `yield* name` operands inside `site`, which the rewrite replaces (its spec then names
 * each service as a type). One edit set per declaration: inline `type` specifiers, or `import type { ... }` when no
 * value specifier is left (T-1390). A name read elsewhere, not a plain named import, or already type-only is skipped.
 */
export function typeOnlyImportAfterGen(
  sourceCode: SourceCode,
  site: NodeRecord,
  names: readonly string[],
): readonly Edit[] {
  const program = rootOf(site);
  if (program === undefined) return [];
  const siteRange = rangeOf(site);
  const nodes = descendantsOf(program);
  const replaced = (node: NodeRecord): boolean => isReplacedYield(node, siteRange);
  const edits: Edit[] = [];
  for (const statement of program['body'] as readonly NodeRecord[]) {
    const fates = new Map<NodeRecord, SpecifierFate>();
    for (const name of names) {
      const target = convertible(statement, name);
      if (target === undefined) continue;
      if (nameUseOf(nodes, statement, name, replaced) !== 'value') fates.set(target, 'type');
    }
    if (fates.size > 0) edits.push(...importRewriteEdits(sourceCode.text, statement, fates));
  }
  return edits;
}
