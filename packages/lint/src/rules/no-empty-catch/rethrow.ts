import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Name used for the parameter the suggestion adds to a parameterless `catch`. */
export const ADDED_PARAMETER_NAME = 'error';

/** A text edit in absolute offsets: replace `[start, end]` with `text`. */
export interface RethrowEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** A comment inside the block: its text and end offset. */
export interface BlockComment {
  readonly value: string;
  readonly end: number;
}

/** True when a comment starts with the marker and has non-blank text after it. */
export function isMarker(comment: BlockComment, marker: string): boolean {
  const text = comment.value.trim();
  return text.startsWith(marker) && text.slice(marker.length).trim() !== '';
}

function indentOfLineAt(source: string, offset: number): string {
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  const match = /^[ \t]*/.exec(source.slice(lineStart, offset));
  return match === null ? '' : match[0];
}

/** Edits that make an empty `catch` clause rethrow its error, or undefined when the parameter is a pattern. */
export function rethrowEdits(
  source: string,
  clause: NodeRecord,
  comments: readonly BlockComment[],
): readonly RethrowEdit[] | undefined {
  const param = clause['param'];
  const block = clause['body'];
  if (!isRecord(block)) return undefined;
  if (isRecord(param) && param['type'] !== 'Identifier') return undefined;
  const name = isRecord(param) ? String(param['name']) : ADDED_PARAMETER_NAME;
  const edits: RethrowEdit[] = [];
  const [clauseStart] = rangeOf(clause);
  if (!isRecord(param)) {
    const at = clauseStart + 'catch'.length;
    edits.push({ range: [at, at], text: ` (${name})` });
  }
  const [blockStart, blockEnd] = rangeOf(block);
  const statement = `throw ${name};`;
  const last = comments.reduce((end, comment) => Math.max(end, comment.end), blockStart + 1);
  if (!source.slice(blockStart, blockEnd).includes('\n')) {
    edits.push(
      comments.length === 0
        ? { range: [blockStart, blockEnd], text: `{ ${statement} }` }
        : { range: [last, last], text: ` ${statement}` },
    );
  } else {
    const indent = indentOfLineAt(source, blockEnd - 1);
    edits.push({ range: [last, last], text: `\n${indent}  ${statement}` });
  }
  return edits;
}
