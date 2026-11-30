import type { SourceCode } from '@oxlint/plugins';
import { rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** Start of the comment block that sits directly above `node` (no blank line between), else the start of `node`. */
export function anchorStart(sourceCode: SourceCode, node: NodeRecord): number {
  let start = rangeOf(node)[0];
  const text = sourceCode.text;
  for (;;) {
    const comment = sourceCode.getAllComments().find((entry) => {
      const [from, to] = entry.range;
      const gap = text.slice(to, start);
      const lineStart = text.lastIndexOf('\n', from - 1) + 1;
      return (
        to <= start &&
        /^\s*$/.test(gap) &&
        !/\n\s*\n/.test(gap) &&
        /^\s*$/.test(text.slice(lineStart, from))
      );
    });
    if (comment === undefined) return start;
    start = comment.range[0];
  }
}
