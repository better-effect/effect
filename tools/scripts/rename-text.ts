export const RENAME_TRAILER_KEY = 'Rename-only';
export const LINE_ADDED = 'line added';
export const LINE_REMOVED = 'line removed';
export const FINAL_NEWLINE = 'final newline';

const ARROW = '->';
const IDENTIFIER: RegExp = Object.freeze(/^[A-Za-z_$][\w$]*$/u);
const NO_TOKEN = '';

export interface Rename {
  readonly oldName: string;
  readonly newName: string;
}

export interface Unexplained {
  readonly line: number;
  readonly token: string;
}

export function renameOf(text: string): Rename | undefined {
  const parts = text.split(ARROW).map((part) => part.trim());
  const [oldName = NO_TOKEN, newName = NO_TOKEN] = parts;
  const valid =
    parts.length === 2 &&
    IDENTIFIER.test(oldName) &&
    IDENTIFIER.test(newName) &&
    oldName !== newName;
  return valid ? { oldName, newName } : undefined;
}

const isQuote = (char: string): boolean => char === "'" || char === '"';
const BACKSLASH = '\\';
const BLOCK_COMMENT_END = '*/';

function markTo(mask: Uint8Array, from: number, to: number): number {
  mask.fill(1, from, Math.min(to, mask.length));
  return to;
}

function endOfQuoted(text: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < text.length && text[index] !== '\n') {
    if (text[index] === BACKSLASH) index += 1;
    else if (text[index] === quote) return index + 1;
    index += 1;
  }
  return Math.min(index, text.length);
}

function endOfLine(text: string, start: number): number {
  const end = text.indexOf('\n', start);
  return end === -1 ? text.length : end;
}

function endOfBlock(text: string, start: number): number {
  const end = text.indexOf(BLOCK_COMMENT_END, start + 2);
  return end === -1 ? text.length : end + BLOCK_COMMENT_END.length;
}

function scanTemplate(text: string, start: number, mask: Uint8Array): number {
  let index = start + 1;
  let opaque = start;
  while (index < text.length) {
    const char = text[index];
    if (char === BACKSLASH) {
      index += 2;
    } else if (char === '`') {
      return markTo(mask, opaque, index + 1);
    } else if (char === '$' && text[index + 1] === '{') {
      markTo(mask, opaque, index + 2);
      index = scanCode(text, index + 2, mask, true);
      opaque = index;
    } else {
      index += 1;
    }
  }
  return markTo(mask, opaque, index);
}

function opaqueEnd(text: string, index: number, mask: Uint8Array): number | undefined {
  const char = text[index] ?? '';
  const next = text[index + 1];
  if (isQuote(char)) return markTo(mask, index, endOfQuoted(text, index, char));
  if (char === '`') return scanTemplate(text, index, mask);
  if (char === '/' && next === '/') return markTo(mask, index, endOfLine(text, index));
  if (char === '/' && next === '*') return markTo(mask, index, endOfBlock(text, index));
  return undefined;
}

function scanCode(text: string, from: number, mask: Uint8Array, nested: boolean): number {
  let index = from;
  let depth = 0;
  while (index < text.length) {
    const skipped = opaqueEnd(text, index, mask);
    if (skipped !== undefined) {
      index = skipped;
      continue;
    }
    const char = text[index];
    if (nested && char === '}' && depth === 0) return index + 1;
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    index += 1;
  }
  return index;
}

function opaqueMask(text: string): Uint8Array {
  const mask = new Uint8Array(text.length);
  scanCode(text, 0, mask, false);
  return mask;
}

export function applyRenames(text: string, renames: readonly Rename[]): string {
  if (renames.length === 0) return text;
  const replacement = new Map(renames.map((rename) => [rename.oldName, rename.newName]));
  const names = [...replacement.keys()]
    .toSorted((left, right) => right.length - left.length)
    .map((name) => name.replaceAll('$', String.raw`\$`));
  const pattern = new RegExp(`(?<![\\w$])(?:${names.join('|')})(?![\\w$])`, 'gu');
  const mask = opaqueMask(text);
  return text.replace(pattern, (name, offset: number) =>
    mask[offset] === 1 ? name : (replacement.get(name) ?? name),
  );
}

function linesOf(text: string): readonly string[] {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

function tokensOf(line: string): readonly string[] {
  return line.match(/[\w$]+|[^\s\w$]/gu) ?? [];
}

function tokenOf(expected: string, actual: string): string {
  const known = new Set(tokensOf(expected));
  const found = tokensOf(actual).find((token) => !known.has(token));
  return found ?? (actual.trim() === '' ? LINE_REMOVED : actual.trim());
}

function lengthDifference(want: number, got: number): Unexplained | undefined {
  const common = Math.min(want, got);
  if (got > want) return { line: common + 1, token: LINE_ADDED };
  return want > got ? { line: common + 1, token: LINE_REMOVED } : undefined;
}

export function firstUnexplained(expected: string, actual: string): Unexplained | undefined {
  const want = linesOf(expected);
  const got = linesOf(actual);
  const at = want.findIndex((line, index) => line !== got[index] && index < got.length);
  if (at !== -1) return { line: at + 1, token: tokenOf(want[at] ?? '', got[at] ?? '') };
  const counted = lengthDifference(want.length, got.length);
  if (counted !== undefined || expected === actual) return counted;
  return { line: got.length, token: FINAL_NEWLINE };
}

export function explainChange(
  before: string,
  after: string,
  renames: readonly Rename[],
): Unexplained | undefined {
  return firstUnexplained(applyRenames(before, renames), after);
}
