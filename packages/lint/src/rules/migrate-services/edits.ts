import { descendantNodes, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { separateWords } from '../../kit/separate-words.ts';

export interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export function spanningReplacement(
  source: string,
  edits: readonly Edit[],
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const sorted = separateWords(source, edits).toSorted(
    (leftEdit, rightEdit) => leftEdit.range[0] - rightEdit.range[0],
  );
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

export function descendantsOf(root: NodeRecord): readonly NodeRecord[] {
  return [...descendantNodes(root)].toSorted(
    (leftNode, rightNode) => rangeOf(leftNode)[0] - rangeOf(rightNode)[0],
  );
}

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
