export const OPTIONAL_DEPENDENCIES = 'optionalDependencies';

/** The first problem that `check` finds, in the order of the items. */
export function firstProblem<Item>(
  items: Iterable<Item>,
  check: (item: Item, index: number) => string | undefined,
): string | undefined {
  let index = 0;
  for (const item of items) {
    const problem = check(item, index);
    if (problem !== undefined) return problem;
    index += 1;
  }
  return undefined;
}

export const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Checks a line with content: blank lines and comments hold nothing, and a tab indent is refused. */
export function onContent<Found>(
  raw: string,
  line: number,
  check: (body: string, indent: number) => Found,
): Found | string | undefined {
  const body = raw.trim();
  if (body === '' || body.startsWith('#')) return undefined;
  const indent = indentOf(raw);
  if (raw.slice(0, indent).includes('\t')) return `line ${String(line)} is indented with a tab`;
  return check(body, indent);
}
