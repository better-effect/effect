export const RENAME_TRAILER_KEY = 'Rename-only';
export const LINE_ADDED = 'line added';
export const LINE_REMOVED = 'line removed';
export const FINAL_NEWLINE = 'final newline';

const ARROW = '->';
const IDENTIFIER: RegExp = Object.freeze(/^[A-Za-z_$][\w$]*$/u);
const NO_TOKEN = '';
const REGEX_PREFIX_WORDS: ReadonlySet<string> = new Set([
  'await',
  'case',
  'delete',
  'do',
  'else',
  'in',
  'instanceof',
  'new',
  'of',
  'return',
  'throw',
  'typeof',
  'void',
  'yield',
]);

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

function endOfRegex(text: string, start: number): number {
  let index = start + 1;
  let inClass = false;
  while (index < text.length && text[index] !== '\n') {
    const char = text[index] ?? '';
    if (char === '/' && !inClass) return regexFlagsEnd(text, index + 1);
    if (char === BACKSLASH) index += 1;
    if (char === '[') inClass = true;
    if (char === ']' && inClass) inClass = false;
    index += 1;
  }
  return Math.min(index, text.length);
}

function regexFlagsEnd(text: string, start: number): number {
  let index = start;
  while (/[A-Za-z]/u.test(text[index] ?? '')) index += 1;
  return index;
}

function wordEnd(text: string, start: number): number {
  let index = start + 1;
  while (/[\w$]/u.test(text[index] ?? '')) index += 1;
  return index;
}

function numberEnd(text: string, start: number): number {
  let index = start + 1;
  while (/[\w.]/u.test(text[index] ?? '')) index += 1;
  return index;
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

interface ScanState {
  readonly index: number;
  readonly depth: number;
  readonly regexAllowed: boolean | undefined;
}

function skipOpaqueToken(text: string, state: ScanState, mask: Uint8Array): ScanState | undefined {
  if (mask[state.index] === 1) {
    return { ...state, index: state.index + 1 };
  }
  if (/\s/u.test(text[state.index] ?? '')) {
    return { ...state, index: state.index + 1 };
  }
  const end = opaqueEnd(text, state.index, mask);
  if (end === undefined) return undefined;
  const char = text[state.index] ?? '';
  const comment = char === '/' && (text[state.index + 1] === '/' || text[state.index + 1] === '*');
  return { ...state, index: end, regexAllowed: comment ? state.regexAllowed : false };
}

function regexEnd(text: string, state: ScanState, mask: Uint8Array): ScanState | undefined {
  if (text[state.index] !== '/') return undefined;
  if (state.regexAllowed === true) {
    const end = markTo(mask, state.index, endOfRegex(text, state.index));
    return { ...state, index: end, regexAllowed: false };
  }
  if (state.regexAllowed === undefined) {
    const end = markTo(mask, state.index, endOfLine(text, state.index));
    return { ...state, index: end };
  }
  return { ...state, index: state.index + 1, regexAllowed: true };
}

function wordState(text: string, state: ScanState): ScanState | undefined {
  const char = text[state.index] ?? '';
  if (!/[A-Za-z_$]/u.test(char)) return undefined;
  const end = wordEnd(text, state.index);
  const word = text.slice(state.index, end);
  return { ...state, index: end, regexAllowed: REGEX_PREFIX_WORDS.has(word) };
}

function numberState(text: string, state: ScanState): ScanState | undefined {
  if (!/[0-9]/u.test(text[state.index] ?? '')) return undefined;
  return { ...state, index: numberEnd(text, state.index), regexAllowed: false };
}

function regexStateAfter(char: string): boolean | undefined {
  if ('([{'.includes(char)) return true;
  if (')]}'.includes(char)) return undefined;
  if (char === '.') return false;
  return ',;:?=+-*%!&|^~<>/'.includes(char) ? true : undefined;
}

function depthAfter(char: string, depth: number): number {
  if (char === '{') return depth + 1;
  return char === '}' ? depth - 1 : depth;
}

function punctuationState(text: string, state: ScanState): ScanState {
  const char = text[state.index] ?? '';
  const depth = depthAfter(char, state.depth);
  return { ...state, index: state.index + 1, depth, regexAllowed: regexStateAfter(char) };
}

function scanCode(text: string, from: number, mask: Uint8Array, nested: boolean): number {
  let state: ScanState = { index: from, depth: 0, regexAllowed: true };
  while (state.index < text.length) {
    const opaque = skipOpaqueToken(text, state, mask);
    if (opaque !== undefined) {
      state = opaque;
      continue;
    }
    const char = text[state.index] ?? '';
    if (nested && char === '}' && state.depth === 0) return state.index + 1;
    const regex = regexEnd(text, state, mask);
    if (regex !== undefined) {
      state = regex;
      continue;
    }
    const word = wordState(text, state);
    if (word !== undefined) {
      state = word;
      continue;
    }
    const number = numberState(text, state);
    state = number ?? punctuationState(text, state);
  }
  return state.index;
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
