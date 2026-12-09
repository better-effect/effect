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

export function applyRenames(text: string, renames: readonly Rename[]): string {
  if (renames.length === 0) return text;
  const replacement = new Map(renames.map((rename) => [rename.oldName, rename.newName]));
  const names = [...replacement.keys()]
    .toSorted((left, right) => right.length - left.length)
    .map((name) => name.replaceAll('$', String.raw`\$`));
  const pattern = new RegExp(`(?<![\\w$])(?:${names.join('|')})(?![\\w$])`, 'gu');
  return text.replace(pattern, (name) => replacement.get(name) ?? name);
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
