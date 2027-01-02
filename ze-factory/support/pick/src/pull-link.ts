import { closesLineOf, linesOutsideCode } from './model.ts';

export type PullLink =
  | { readonly kind: 'linked' | 'not-open'; readonly issue: number }
  | { readonly kind: 'other-form'; readonly issues: readonly number[] }
  | { readonly kind: 'no-issue' };

const REPO = Object.freeze(String.raw`[\w.-]+/[\w.-]+`);
const REFERENCE = Object.freeze(
  String.raw`(?:(?:(?:(?<!_)|(?!_))${REPO})?#|GH-|https://github\.com/${REPO}/issues/)(\d+)`,
);
const CLOSING_WORD = Object.freeze(
  String.raw`(?<![\p{L}\p{N}]|[\p{L}\p{N}]_)(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)`,
);
const OPENING = '[*_`<[(]*';
const ENDING = '[*_`>\\])]*';
const BEFORE_FIRST = Object.freeze(String.raw`[*_]*(?::[*_]*)?\s+(?:issues?:?\s+)?`);
const BETWEEN = Object.freeze(String.raw`\s*(?:,\s*and|,|and|&)\s*`);
const NAMES_NUMBER = Object.freeze(/(?:#|GH-)\d/iu);

function unlinked(line: string): string {
  const end = /[)\s]/gu;
  const parts: string[] = [];
  let read = 0;
  let copied = 0;
  let stop = -1;
  while (read < line.length) {
    const start = line.indexOf('[', read);
    if (start === -1) break;
    const close = line.indexOf(']', start + 1);
    if (close === -1) break;
    read = close + 1;
    if (line[read] !== '(') continue;
    if (stop < read + 1) {
      end.lastIndex = read + 1;
      const match = end.exec(line);
      if (!match) break;
      stop = match.index;
    }
    if (line[stop] !== ')') continue;
    const text = line.slice(start + 1, close);
    parts.push(
      line.slice(copied, start),
      NAMES_NUMBER.test(text) ? text : line.slice(read + 1, stop),
    );
    read = stop + 1;
    copied = read;
  }
  parts.push(line.slice(copied));
  return parts.join('');
}

function namedIn(line: string): readonly number[] {
  const text = unlinked(line);
  const closing = new RegExp(CLOSING_WORD + BEFORE_FIRST, 'giu');
  const item = new RegExp(`${OPENING}${REFERENCE}${ENDING}`, 'iyu');
  const between = new RegExp(BETWEEN, 'iyu');
  const numbers: number[] = [];
  while (closing.test(text)) {
    item.lastIndex = closing.lastIndex;
    for (let match = item.exec(text); match !== null; match = item.exec(text)) {
      numbers.push(Number(match[1]));
      closing.lastIndex = item.lastIndex;
      between.lastIndex = item.lastIndex;
      if (!between.test(text)) break;
      item.lastIndex = between.lastIndex;
    }
  }
  return numbers;
}

export function pullLinkOf(body: string, isOpen: (issue: number) => boolean): PullLink {
  const issue = closesLineOf(body);
  if (issue !== undefined) return { kind: isOpen(issue) ? 'linked' : 'not-open', issue };
  const issues = [...new Set(linesOutsideCode(body.split(/\r?\n/u)).flatMap(namedIn))];
  return issues.length === 0 ? { kind: 'no-issue' } : { kind: 'other-form', issues };
}
