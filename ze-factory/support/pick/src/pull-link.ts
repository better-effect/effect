import { closesLineOf, linesOutsideCode } from './model.ts';

export type PullLink =
  | { readonly kind: 'linked' | 'not-open'; readonly issue: number }
  | { readonly kind: 'other-form'; readonly issues: readonly number[] }
  | { readonly kind: 'no-issue' };

function namedIn(line: string): readonly number[] {
  return Array.from(
    line.matchAll(
      /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+#\d+(?:\s*(?:,|and)\s*#\d+)*/giu,
    ),
  ).flatMap(([found]) => Array.from(found.matchAll(/#(\d+)/gu), (number) => Number(number[1])));
}

export function pullLinkOf(body: string, isOpen: (issue: number) => boolean): PullLink {
  const issue = closesLineOf(body);
  if (issue !== undefined) return { kind: isOpen(issue) ? 'linked' : 'not-open', issue };
  const issues = [...new Set(linesOutsideCode(body.split(/\r?\n/u)).flatMap(namedIn))];
  return issues.length === 0 ? { kind: 'no-issue' } : { kind: 'other-form', issues };
}
