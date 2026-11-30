import type { SourceCode } from '@oxlint/plugins';
import { asNode, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf, identifierName } from '../migrate-services/edits.ts';
import type { Edit } from '../migrate-services/edits.ts';

function rootOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

/** Whether `node` (an identifier named like the service) is a value read rather than a type name or a property label. */
function isValueRead(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return true;
  if (parent['type'] === 'TSTypeReference' && parent['typeName'] === node) return false;
  if (parent['type'] === 'MemberExpression' && parent['property'] === node) {
    return parent['computed'] === true;
  }
  if (parent['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true) {
    return parent['shorthand'] === true;
  }
  return true;
}

/**
 * Edit that turns the import of `name` type-only once the generator at `site` no longer reads it as a value:
 * the only value uses left are `yield* name` operands inside `site`, which the rewrite replaces. Undefined when
 * the name is read elsewhere, is not a plain named import, or is already type-only.
 */
export function typeOnlyImportAfterGen(
  sourceCode: SourceCode,
  site: NodeRecord,
  name: string,
): Edit | undefined {
  const program = rootOf(site);
  if (program === undefined) return undefined;
  const [siteFrom, siteTo] = rangeOf(site);
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration' || statement['importKind'] === 'type') continue;
    const specifiers = statement['specifiers'] as readonly NodeRecord[];
    const target = specifiers.find((s) => identifierName(s['local']) === name);
    if (target === undefined) continue;
    if (target['type'] !== 'ImportSpecifier' || target['importKind'] === 'type') return undefined;
    const [from, to] = rangeOf(statement);
    const stillRead = descendantsOf(program).some((node) => {
      if (identifierName(node) !== name) return false;
      const start = rangeOf(node)[0];
      if (start >= from && start < to) return false;
      if (!isValueRead(node)) return false;
      const parent = parentOf(node);
      const replaced =
        start >= siteFrom &&
        start < siteTo &&
        parent?.['type'] === 'YieldExpression' &&
        parent['argument'] === node;
      return !replaced;
    });
    if (stillRead) return undefined;
    const text = sourceCode.getText(asNode(statement));
    if (specifiers.length === 1) {
      return { range: [from, to], text: text.replace(/^import\s+/, 'import type ') };
    }
    const [specifierFrom] = rangeOf(target);
    return { range: [specifierFrom, specifierFrom], text: 'type ' };
  }
  return undefined;
}
