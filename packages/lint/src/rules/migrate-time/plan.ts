import type { SourceCode } from '@oxlint/plugins';

/** A text replacement of one source range. */
export interface Fix {
  readonly range: readonly [number, number];
  readonly text: string;
}

/**
 * What one visited node gets: a message, whether an automatic rewrite exists for it (so outer nodes wait for it),
 * and the replacement when this report carries it (a rewrite shared by several reports sits on one of them).
 */
export interface Plan {
  readonly messageId: string;
  readonly auto: boolean;
  readonly fix?: Fix;
}

/** Edit inside a larger range, in absolute offsets. */
export interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Text of `outer` with the (non-overlapping) edits applied. */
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
