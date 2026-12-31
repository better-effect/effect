import type { SourceCode } from '@oxlint/plugins';
import {
  childNodes,
  isMemberPropertyName,
  isPlainPropertyKey,
  isRecord,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { listOf } from '../../kit/node-guards.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function patternNames(pattern: unknown, into: Set<string>): void {
  if (!isRecord(pattern)) return;
  const name = nameOf(pattern);
  if (name !== undefined) into.add(name);
  else for (const child of childNodes(pattern)) patternNames(child, into);
}

function boundNames(node: NodeRecord, into: Set<string>): void {
  const type = node['type'];
  if (type === 'VariableDeclarator') patternNames(node['id'], into);
  else if (type === 'CatchClause') patternNames(node['param'], into);
  else if (Array.isArray(node['params'])) {
    for (const param of listOf(node['params'])) patternNames(param, into);
  }
  for (const child of childNodes(node)) boundNames(child, into);
}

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

function shorthandReadEdit(node: NodeRecord, reads: ReadonlyMap<string, string>): Edit | undefined {
  const key = nameOf(node['key']);
  const read = key === undefined ? undefined : reads.get(key);
  return key !== undefined && read !== undefined
    ? { range: rangeOf(node), text: `${key}: ${read}` }
    : undefined;
}

function isNonReadPosition(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return isMemberPropertyName(node, parent) || isPlainPropertyKey(node, parent);
}

function identifierReadEdit(
  node: NodeRecord,
  reads: ReadonlyMap<string, string>,
): Edit | undefined {
  const name = nameOf(node);
  const read = name === undefined ? undefined : reads.get(name);
  if (read === undefined || isNonReadPosition(node)) return undefined;
  return { range: rangeOf(node), text: read };
}

function readsOf(
  names: ReadonlySet<string>,
  renames: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const reads = new Map<string, string>();
  for (const name of names) reads.set(name, `${name}.value`);
  for (const [from, to] of renames) reads.set(from, to);
  return reads;
}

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

export function valueReadText(
  sourceCode: SourceCode,
  root: NodeRecord,
  names: ReadonlySet<string>,
  renames: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  const edits = valueReadEdits(root, names, renames);
  return edits === undefined ? undefined : applyEdits(sourceCode, rangeOf(root), edits);
}
