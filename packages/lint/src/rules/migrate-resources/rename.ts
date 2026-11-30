import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';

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

/** Edit that reads the shorthand property `{ x }` as `{ x: <read> }` when `x` has a replacement read. */
function shorthandReadEdit(node: NodeRecord, reads: ReadonlyMap<string, string>): Edit | undefined {
  const key = nameOf(node['key']);
  const read = key === undefined ? undefined : reads.get(key);
  return key !== undefined && read !== undefined
    ? { range: rangeOf(node), text: `${key}: ${read}` }
    : undefined;
}

/** True when `node` is a member name or a property key, which does not read a binding. */
function isNonReadPosition(node: NodeRecord): boolean {
  const parent = parentOf(node);
  const isMember =
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true;
  const isKey =
    parent?.['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true;
  return isMember || isKey;
}

/** Edit that reads the identifier `node` through its replacement read, when it has one and is a read. */
function identifierReadEdit(
  node: NodeRecord,
  reads: ReadonlyMap<string, string>,
): Edit | undefined {
  const name = nameOf(node);
  const read = name === undefined ? undefined : reads.get(name);
  if (read === undefined || isNonReadPosition(node)) return undefined;
  return { range: rangeOf(node), text: read };
}

/** Replacement read per name: a resource binding in `names` reads `<name>.value`, a renamed one its new name. */
function readsOf(
  names: ReadonlySet<string>,
  renames: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const reads = new Map<string, string>();
  for (const name of names) reads.set(name, `${name}.value`);
  for (const [from, to] of renames) reads.set(from, to);
  return reads;
}

/**
 * Edits that read each resource binding in `names` as `<name>.value` inside `root` (a shorthand property `{ x }`
 * becomes `{ x: x.value }`), and each name in `renames` as its new name. Undefined when `root` declares a binding
 * of one of the names (shadowing).
 */
export function valueReadEdits(
  root: NodeRecord,
  names: ReadonlySet<string>,
  renames: ReadonlyMap<string, string> = new Map(),
): readonly Edit[] | undefined {
  const reads = readsOf(names, renames);
  if (reads.size === 0) return [];
  const declared = new Set<string>();
  boundNames(root, declared);
  for (const name of reads.keys()) if (declared.has(name)) return undefined;
  const edits: Edit[] = [];
  const walk = (node: NodeRecord): void => {
    const edit =
      node['type'] === 'Property' && node['shorthand'] === true
        ? shorthandReadEdit(node, reads)
        : identifierReadEdit(node, reads);
    if (edit !== undefined) edits.push(edit);
    if (node['type'] === 'Property' && node['shorthand'] === true) return;
    for (const child of childNodes(node)) walk(child);
  };
  walk(root);
  return edits;
}

/** Source text of `root` with the resource bindings in `names` read as `<name>.value` and `renames` applied; undefined on shadowing. */
export function valueReadText(
  sourceCode: SourceCode,
  root: NodeRecord,
  names: ReadonlySet<string>,
  renames: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  const edits = valueReadEdits(root, names, renames);
  return edits === undefined ? undefined : applyEdits(sourceCode, rangeOf(root), edits);
}
