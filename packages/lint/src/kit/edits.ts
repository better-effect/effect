import type { Fix, Fixer, SourceCode } from '@oxlint/plugins';
import { span } from './ast.ts';
import type { NodeRecord } from './ast.ts';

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

/** Adds `name` to an object pattern: as its only property, before a rest element, or after the last property. */
export function addToObjectPattern(fixer: Fixer, pattern: NodeRecord, name: string): Fix {
  const properties = Array.isArray(pattern['properties'])
    ? (pattern['properties'] as readonly NodeRecord[])
    : [];
  const last = properties.at(-1);
  if (last === undefined) return fixer.replaceTextRange(span(pattern), `{ ${name} }`);
  if (last['type'] === 'RestElement') return fixer.insertTextBeforeRange(span(last), `${name}, `);
  return fixer.insertTextAfterRange(span(last), `, ${name}`);
}
