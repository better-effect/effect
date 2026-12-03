import { descendantNodes, parentOf, rangeOf } from '../../kit/ast.ts';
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
  const sorted = [...edits].sort((leftEdit, rightEdit) => leftEdit.range[0] - rightEdit.range[0]);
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

/** Every descendant of `root`, ordered by start offset. */
export function descendantsOf(root: NodeRecord): readonly NodeRecord[] {
  return [...descendantNodes(root)].sort(
    (leftNode, rightNode) => rangeOf(leftNode)[0] - rangeOf(rightNode)[0],
  );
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
