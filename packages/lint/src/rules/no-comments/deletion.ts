type TextRange = readonly [number, number];

interface RangedComment {
  readonly value: string;
  readonly range: TextRange;
}

const TOOL_PREFIX_FORM = Object.freeze(
  /^(?:[@!/]|#__|#(?:end)?region|# (?:sourceMappingURL|sourceURL|debugId)=|(?:eslint|oxlint|rslint|oxfmt|prettier|biome|dprint|deno)-|(?:tslint|jscpd|cspell):|node:coverage|(?:webpack|rspack|turbopack)[A-Z])/,
);
const TOOL_WORD_FORM = Object.freeze(
  /^(?:eslint|globals?|exported|jshint|jslint|istanbul|c8|v8)(?=\s|$)/,
);
const TOOL_TAG_FORM = Object.freeze(
  /@(?:jsx|license|preserve|jest-environment|vitest-environment)/,
);
const LEADING_MARKS = Object.freeze(/^[\s*]+/);
const LINE_BREAK = Object.freeze(/\r\n|[\n\r\u2028\u2029]/);
const CARRIAGE_RETURN_BREAK = '\r\n';

export function isToolComment(value: string): boolean {
  const text = value.replace(LEADING_MARKS, '');
  return TOOL_PREFIX_FORM.test(text) || TOOL_WORD_FORM.test(text) || TOOL_TAG_FORM.test(text);
}

export function followsToolComment(
  text: string,
  start: number,
  previous: RangedComment | undefined,
): boolean {
  if (previous === undefined || !isToolComment(previous.value)) return false;
  return text.slice(previous.range[1], start).split(LINE_BREAK).length === 2;
}

function lineStartOf(text: string, index: number): number {
  let start = index;
  while (start > 0 && !LINE_BREAK.test(text.charAt(start - 1))) start -= 1;
  return start;
}

function lineEndOf(text: string, index: number): number {
  let end = index;
  while (end < text.length && !LINE_BREAK.test(text.charAt(end))) end += 1;
  return end;
}

function nextLineOf(text: string, lineEnd: number): number {
  if (text.startsWith(CARRIAGE_RETURN_BREAK, lineEnd)) {
    return lineEnd + CARRIAGE_RETURN_BREAK.length;
  }
  return Math.min(lineEnd + 1, text.length);
}

export function deletionRange(text: string, range: TextRange): TextRange | undefined {
  const lineStart = lineStartOf(text, range[0]);
  const lineEnd = lineEndOf(text, range[1]);
  if (text.slice(range[1], lineEnd).trim() !== '') return undefined;
  const code = text.slice(lineStart, range[0]).trimEnd();
  return code === '' ? [lineStart, nextLineOf(text, lineEnd)] : [lineStart + code.length, lineEnd];
}
