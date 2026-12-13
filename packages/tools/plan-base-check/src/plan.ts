export const BASE_LINE: Readonly<RegExp> = Object.freeze(
  /^\s*(?:[-*]\s*)?(?:\*\*)?Base:(?:\*\*)?\s*`?([0-9a-f]{7,40})(?![0-9a-f])`?/,
);
const HEADING: Readonly<RegExp> = Object.freeze(/^### (.+)$/);
const LINE_SUFFIX: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/);

export function readBase(text: string): string | undefined {
  for (const line of text.split('\n')) {
    const found = BASE_LINE.exec(line);
    if (found?.[1] !== undefined) return found[1];
  }
  return undefined;
}

function candidatesIn(text: string): ReadonlySet<string> {
  const found = new Set<string>();
  const codeSpan = /`([^`\n]+)`/g;
  for (const match of text.matchAll(codeSpan)) found.add(match[1] ?? '');
  for (const line of text.split('\n')) {
    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined) found.add(heading[1]);
  }
  return new Set([...found].map((candidate) => candidate.replace(LINE_SUFFIX, '')));
}

export function listedPaths(text: string, changed: readonly string[]): readonly string[] {
  const candidates = candidatesIn(text);
  return changed.filter((name) => candidates.has(name)).toSorted();
}
