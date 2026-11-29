import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** One text replacement over absolute source offsets. */
export interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Applies non-overlapping edits to the source slice they span; undefined when two edits overlap. */
export function spanningReplacement(
  source: string,
  edits: readonly Edit[],
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const sorted = [...edits].sort((a, b) => a.range[0] - b.range[0]);
  const first = sorted[0];
  if (first === undefined) return undefined;
  const start = first.range[0];
  let cursor = start;
  let out = '';
  for (const edit of sorted) {
    if (edit.range[0] < cursor) return undefined;
    out += source.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  return { range: [start, cursor], text: out };
}

/** Type arguments of a call, under typescript-eslint (`typeArguments`) or older naming (`typeParameters`). */
export function callTypeArgs(call: NodeRecord): readonly NodeRecord[] {
  for (const key of ['typeArguments', 'typeParameters']) {
    const holder = call[key];
    if (isRecord(holder) && Array.isArray(holder['params'])) {
      return (holder['params'] as readonly unknown[]).filter(isRecord);
    }
  }
  return [];
}

/** Every descendant of `root` (depth first, iterative). */
export function descendantsOf(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    out.push(current);
    stack.push(...childNodes(current));
  }
  return out.sort((a, b) => rangeOf(a)[0] - rangeOf(b)[0]);
}

/** Name of an Identifier node. */
export function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

/** Closest function (arrow, expression or declaration) around `node`. */
export function enclosingFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    const type = current['type'];
    if (
      type === 'ArrowFunctionExpression' ||
      type === 'FunctionExpression' ||
      type === 'FunctionDeclaration'
    ) {
      return current;
    }
    current = parentOf(current);
  }
  return undefined;
}
