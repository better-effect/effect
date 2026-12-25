export type ReplacementProblem =
  | 'empty'
  | 'cut'
  | 'link-only'
  | 'open-question'
  | 'other-row'
  | 'op-not-used'
  | 'op-unnamed';

const LINK = /https?:\/\/\S+|`?#[\w-]+`?/g;
const SEPARATORS = /[\s.,;:()]+/g;
const OPEN_QUESTION = /\bQ-[A-Z]\w*-\d+/;
const OTHER_ROW = /\brow of the same name\b/;
const OP_NOT_USED = /\bawait (?:settle|asResult)\(/;
const OP_UNNAMED = /\bop(?:<[^`]*>)?\(\)/;

function isBlank(text: string): boolean {
  return text.trim() === '';
}

function isCut(text: string): boolean {
  return text.trimEnd().endsWith('…') || text.split('`').length % 2 === 0;
}

function isLinkOnly(text: string): boolean {
  return !isBlank(text) && text.replaceAll(LINK, '').replaceAll(SEPARATORS, '') === '';
}

const CHECKS: readonly (readonly [ReplacementProblem, (text: string) => boolean])[] = [
  ['empty', isBlank],
  ['cut', isCut],
  ['link-only', isLinkOnly],
  ['open-question', (text) => OPEN_QUESTION.test(text)],
  ['other-row', (text) => OTHER_ROW.test(text)],
  ['op-not-used', (text) => OP_NOT_USED.test(text)],
  ['op-unnamed', (text) => OP_UNNAMED.test(text)],
];

export function replacementProblems(text: string): readonly ReplacementProblem[] {
  return CHECKS.filter(([, matches]) => matches(text)).map(([problem]) => problem);
}
