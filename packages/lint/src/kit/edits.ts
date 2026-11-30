import type { SourceCode } from '@oxlint/plugins';

/** Edit of one source range, in absolute offsets. */
export interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Text of the range `outer` with the (non-overlapping) edits applied. */
export function applyEdits(
  sourceCode: SourceCode,
  outer: readonly [number, number],
  edits: readonly Edit[],
): string {
  const ordered = [...edits].sort((left, right) => right.range[0] - left.range[0]);
  let text = sourceCode.text.slice(outer[0], outer[1]);
  for (const edit of ordered) {
    text = `${text.slice(0, edit.range[0] - outer[0])}${edit.text}${text.slice(edit.range[1] - outer[0])}`;
  }
  return text;
}
