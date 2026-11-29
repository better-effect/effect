import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function patternNames(pattern: unknown, into: Set<string>): void {
  if (!isRecord(pattern)) return;
  const name = nameOf(pattern);
  if (name !== undefined) into.add(name);
  else for (const child of childNodes(pattern)) patternNames(child, into);
}

/** Names bound anywhere inside `node`: parameters, variable declarators and catch parameters. */
function boundNames(node: NodeRecord, into: Set<string>): void {
  const type = node['type'];
  if (type === 'VariableDeclarator') patternNames(node['id'], into);
  else if (type === 'CatchClause') patternNames(node['param'], into);
  else if (Array.isArray(node['params'])) {
    for (const param of node['params'] as readonly unknown[]) patternNames(param, into);
  }
  for (const child of childNodes(node)) boundNames(child, into);
}

/** Every identifier name used inside `node`. */
export function identifierNames(node: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  const walk = (current: NodeRecord): void => {
    const name = nameOf(current);
    if (name !== undefined) names.add(name);
    for (const child of childNodes(current)) walk(child);
  };
  walk(node);
  return names;
}

/**
 * Source text of `root` with every reference to `from` replaced by `to` (a shorthand property `{ from }`
 * becomes `{ from: to }`). Undefined when `root` declares its own binding named `from` (shadowing).
 */
export function renameReferences(
  sourceCode: SourceCode,
  root: NodeRecord,
  from: string,
  to: string,
): string | undefined {
  const declared = new Set<string>();
  boundNames(root, declared);
  if (declared.has(from)) return undefined;
  const [start, end] = rangeOf(root);
  const hits: { readonly range: readonly [number, number]; readonly text: string }[] = [];
  const walk = (node: NodeRecord): void => {
    if (node['type'] === 'Property' && node['shorthand'] === true) {
      if (nameOf(node['key']) === from) hits.push({ range: rangeOf(node), text: `${from}: ${to}` });
      return;
    }
    if (nameOf(node) === from) {
      const parent = parentOf(node);
      const isMember =
        parent?.['type'] === 'MemberExpression' &&
        parent['property'] === node &&
        parent['computed'] !== true;
      const isKey =
        parent?.['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true;
      if (!isMember && !isKey) hits.push({ range: rangeOf(node), text: to });
    }
    for (const child of childNodes(node)) walk(child);
  };
  walk(root);
  let out = '';
  let position = start;
  for (const hit of hits.sort((a, b) => a.range[0] - b.range[0])) {
    out += sourceCode.text.slice(position, hit.range[0]) + hit.text;
    position = hit.range[1];
  }
  return out + sourceCode.text.slice(position, end);
}
