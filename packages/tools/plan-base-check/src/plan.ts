import { parsePlan } from '@better-effect/tools-plan-readers';

export interface Anchor {
  readonly path: string;
  readonly first: number;
  readonly last: number;
}

export interface Listing {
  readonly listed: readonly string[];
  readonly cited: readonly string[];
}

export const BASE_LINE: Readonly<RegExp> = Object.freeze(
  /^\s*(?:[-*]\s*)?(?:\*\*)?Base:(?:\*\*)?\s*`?([0-9a-f]{7,40})(?![0-9a-f])`?/,
);
export const ANCHOR: Readonly<RegExp> = Object.freeze(
  /([\w@.][\w@./-]*\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?/,
);
const HEADING: Readonly<RegExp> = Object.freeze(/^#{3,6} (.+)$/);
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

export function listingOf(
  text: string,
  changed: readonly string[],
  tracked: ReadonlySet<string>,
): Listing {
  const files = new Set(parsePlan(text, tracked).listed);
  const candidates = candidatesIn(text);
  const named = changed.filter((name) => files.has(name) || candidates.has(name)).toSorted();
  if (files.size === 0) return { listed: named, cited: [] };
  return {
    listed: named.filter((name) => files.has(name)),
    cited: named.filter((name) => !files.has(name)),
  };
}

export function anchorsOf(text: string, path: string): readonly Anchor[] {
  const found = new Map<string, Anchor>();
  for (const [, name, from = '', to = from] of text.matchAll(new RegExp(ANCHOR, 'g'))) {
    if (name !== path) continue;
    const first = Number(from);
    found.set(`${from}-${to}`, { path, first, last: Math.max(first, Number(to)) });
  }
  return [...found.values()].toSorted((a, b) =>
    a.first === b.first ? a.last - b.last : a.first - b.first,
  );
}
