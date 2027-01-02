import { closesLineOf, linesOutsideCode } from './model.ts';

export type PullLink =
  | { readonly kind: 'linked' | 'not-open'; readonly issue: number }
  | { readonly kind: 'other-form'; readonly issues: readonly number[] }
  | { readonly kind: 'no-issue' };

const REPO = Object.freeze(String.raw`[\w.-]+/[\w.-]+`);
const REFERENCE = Object.freeze(
  String.raw`(?:(?:${REPO})?#|GH-|https://github\.com/${REPO}/issues/)\d+`,
);
const CLOSING_WORD = Object.freeze(
  String.raw`(?<![\p{L}\p{N}]|[\p{L}\p{N}]_)(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)`,
);
const OPENING = '[*_`<[(]*';
const ENDING = '[*_`>\\])]*';
const BEFORE_FIRST = Object.freeze(String.raw`[*_]*:?[*_]*\s+(?:issues?:?\s+)?`);
const BETWEEN = Object.freeze(String.raw`\s*(?:,\s*and|,|and|&)\s*`);
const ITEM = `${OPENING}${REFERENCE}${ENDING}`;
const CLOSING = Object.freeze(
  new RegExp(`${CLOSING_WORD}${BEFORE_FIRST}${ITEM}(?:${BETWEEN}${ITEM})*`, 'giu'),
);
const REFERENCES = Object.freeze(new RegExp(REFERENCE, 'giu'));
const NAMES_NUMBER = Object.freeze(/(?:#|GH-)\d/iu);

function unlinked(line: string): string {
  return line.replaceAll(/\[([^\]]*)\]\(([^)\s]*)\)/gu, (_, text: string, url: string) =>
    NAMES_NUMBER.test(text) ? text : url,
  );
}

function namedIn(line: string): readonly number[] {
  return Array.from(unlinked(line).matchAll(CLOSING)).flatMap(([found]) =>
    Array.from(found.matchAll(REFERENCES), ([reference]) => Number(/\d+$/u.exec(reference)?.[0])),
  );
}

export function pullLinkOf(body: string, isOpen: (issue: number) => boolean): PullLink {
  const issue = closesLineOf(body);
  if (issue !== undefined) return { kind: isOpen(issue) ? 'linked' : 'not-open', issue };
  const issues = [...new Set(linesOutsideCode(body.split(/\r?\n/u)).flatMap(namedIn))];
  return issues.length === 0 ? { kind: 'no-issue' } : { kind: 'other-form', issues };
}
