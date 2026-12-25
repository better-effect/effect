export const TEST_PATH = Object.freeze(
  /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?)\//,
);
const ASSERTION = Object.freeze(/\bexpect\b|\bassert\b/);
export const REWRITE_REASON = 'tied to the old library internals (marked by the codemod)';

const skippedMarks = (): RegExp =>
  /\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b/g;
const weakMatchers = (): RegExp =>
  /\.(?:toBeTruthy|toBeFalsy|toBeDefined)\(|\bexpect\.(?:anything|any)\(/g;

const countOf = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

function assertionLines(text: string): Map<string, number> {
  const lines = new Map<string, number>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (ASSERTION.test(line)) lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  return lines;
}

export function removedAssertions(before: string, after: string): boolean {
  const kept = assertionLines(after);
  for (const [line, count] of assertionLines(before)) {
    if ((kept.get(line) ?? 0) < count) return true;
  }
  return false;
}

export function checkTestFile(
  file: string,
  before: string,
  after: string,
  marked: ReadonlySet<string>,
): {
  readonly violations: readonly string[];
  readonly removed: boolean;
  readonly rewritten: boolean;
} {
  const violations: string[] = [];
  if (countOf(after, skippedMarks()) > countOf(before, skippedMarks())) {
    violations.push(`${file}: test skipped or marked todo`);
  }
  if (countOf(after, weakMatchers()) > countOf(before, weakMatchers()))
    violations.push(`${file}: matcher loosened`);
  const removed = removedAssertions(before, after);
  if (removed && !marked.has(file)) violations.push(`${file}: assertion removed or changed`);
  return {
    violations,
    removed,
    rewritten: marked.has(file) && (removed || before !== after),
  };
}
