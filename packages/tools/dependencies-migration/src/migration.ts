export const DEPENDS_LABEL: Readonly<RegExp> = Object.freeze(
  /^[\s>*-]*(?:\*\*depends on:\*\*|depends on:)/iu,
);
export const NEXT_LABEL: Readonly<RegExp> = Object.freeze(/\*\*[^*\n]+:\*\*/u);

export interface OpenIssue {
  readonly number: number;
  readonly body: string;
}

export interface Link {
  readonly issue: number;
  readonly blocker: number;
}

export interface Plan {
  readonly issuesWithLines: number;
  readonly links: readonly Link[];
  readonly existing: number;
}

function dependsPart(line: string): string | undefined {
  const start = DEPENDS_LABEL.exec(line);
  if (start === null) return undefined;
  const rest = line.slice(start.index + start[0].length);
  const next = NEXT_LABEL.exec(rest);
  return next === null ? rest : rest.slice(0, next.index);
}

export function dependsOn(body: string): readonly number[] {
  const numbers = new Set<number>();
  for (const line of body.split('\n')) {
    for (const found of (dependsPart(line) ?? '').matchAll(/#(\d+)/gu)) {
      numbers.add(Number(found[1]));
    }
  }
  return [...numbers];
}

export function planLinks(
  issues: readonly OpenIssue[],
  existing: (issue: number) => ReadonlySet<number>,
): Plan {
  const links: Link[] = [];
  let issuesWithLines = 0;
  let known = 0;
  for (const issue of issues) {
    const blockers = dependsOn(issue.body).filter((number) => number !== issue.number);
    if (blockers.length === 0) continue;
    issuesWithLines += 1;
    const linked = existing(issue.number);
    for (const blocker of blockers) {
      if (linked.has(blocker)) known += 1;
      else links.push({ issue: issue.number, blocker });
    }
  }
  return { issuesWithLines, links, existing: known };
}
