import type { SourceCode } from '@oxlint/plugins';

type Comment = ReturnType<SourceCode['getAllComments']>[number];

const LINE_BREAK = Object.freeze(/[\n\r\u2028\u2029]/u);

function separatorOf(comment: Comment): string {
  if (comment.type !== 'Block') return '';
  return LINE_BREAK.test(comment.value) ? '\n' : ' ';
}

export function commentFreeText(sourceCode: SourceCode, range: readonly [number, number]): string {
  const [start, end] = range;
  let out = '';
  let from = start;
  for (const comment of sourceCode.getAllComments()) {
    const [open, close] = comment.range;
    if (open < start || close > end) continue;
    out += `${sourceCode.text.slice(from, open)}${separatorOf(comment)}`;
    from = close;
  }
  return `${out}${sourceCode.text.slice(from, end)}`;
}
