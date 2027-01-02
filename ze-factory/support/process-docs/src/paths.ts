import { escaped, pagePattern } from './layout.ts';
import type { ProcessLayout } from './layout.ts';

const PATH_CHARACTER = Object.freeze(/[\w./@~+-]/u);
const RELATIVE_STEPS = Object.freeze(/^(?:\.{1,2}\/)*$/u);
const ESCAPE = '\\';
const ABSOLUTE_STARTS: readonly string[] = Object.freeze(['/', '~/']);

const processPath = (layout: ProcessLayout): RegExp =>
  new RegExp(`${pagePattern(layout, '[\\w./-]+\\.md')}|${escaped(layout.entry)}`, 'gu');

function tokenBefore(text: string, at: number): string {
  let start = at;
  while (start > 0 && PATH_CHARACTER.test(text[start - 1] ?? '') && text[start - 2] !== ESCAPE) {
    start -= 1;
  }
  return text.slice(start, at);
}

const startsAtRoot = (before: string): boolean =>
  RELATIVE_STEPS.test(before) || ABSOLUTE_STARTS.some((start) => before.startsWith(start));

export function processPathsIn(text: string, layout: ProcessLayout): readonly string[] {
  return [...text.matchAll(processPath(layout))]
    .filter((found) => startsAtRoot(tokenBefore(text, found.index)))
    .map(([named]) => named);
}
