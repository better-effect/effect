import { isHttpsLink } from './links.ts';

export const DOC_BLOCK_FORM: RegExp = Object.freeze(/^\*(?!\*)\s*\S/);

export const ALLOWED_DOC_TAGS: ReadonlySet<string> = new Set(['deprecated', 'internal', 'see']);

export type DocShapeProblem =
  | 'noSummary'
  | 'moreThanOneSentence'
  | 'noSee'
  | 'twoSee'
  | 'seeNotHttps';

export const DOC_SHAPE_PROBLEMS: Readonly<Record<DocShapeProblem, string>> = Object.freeze({
  noSummary: 'it has no summary sentence',
  moreThanOneSentence: 'its summary is more than one sentence',
  noSee: 'it has no @see link',
  twoSee: 'it has more than one @see link',
  seeNotHttps: 'its @see is not an https link',
});

const TAG_FORM = Object.freeze(/(?:^|\s)@([A-Za-z]+)/);
const SENTENCE_BREAK = Object.freeze(/[.!?]\s/);
const BLANK_LINE = Object.freeze(/\n\s*\n/);
const LINE_PREFIX = Object.freeze(/^\s*\*? ?/);

interface CommentText {
  readonly type: string;
  readonly value: string;
}

interface Tag {
  readonly name: string;
  readonly start: number;
  readonly value: string;
}

export function isDocBlock(comment: CommentText): boolean {
  return comment.type === 'Block' && DOC_BLOCK_FORM.test(comment.value);
}

function bodyOf(value: string): string {
  return value
    .split('\n')
    .map((line) => line.replace(LINE_PREFIX, ''))
    .join('\n');
}

function tagsOf(text: string): readonly Tag[] {
  const found = [...text.matchAll(new RegExp(TAG_FORM, 'g'))];
  return found.map((match, index) => {
    const start = match.index;
    const from = start + match[0].length;
    const to = found[index + 1]?.index ?? text.length;
    return { name: match[1] ?? '', start, value: text.slice(from, to).trim() };
  });
}

function seeProblem(tags: readonly Tag[]): string | undefined {
  const sees = tags.filter((tag) => tag.name === 'see');
  if (sees.length === 0) return DOC_SHAPE_PROBLEMS.noSee;
  if (sees.length > 1) return DOC_SHAPE_PROBLEMS.twoSee;
  return isHttpsLink(sees[0]?.value ?? '') ? undefined : DOC_SHAPE_PROBLEMS.seeNotHttps;
}

function summaryProblem(summary: string): string | undefined {
  if (summary === '') return DOC_SHAPE_PROBLEMS.noSummary;
  return BLANK_LINE.test(summary) || SENTENCE_BREAK.test(summary)
    ? DOC_SHAPE_PROBLEMS.moreThanOneSentence
    : undefined;
}

export function docShapeProblem(value: string): string | undefined {
  const text = bodyOf(value);
  const tags = tagsOf(text);
  const summary = text.slice(0, tags[0]?.start ?? text.length).trim();
  const stray = tags.find((tag) => !ALLOWED_DOC_TAGS.has(tag.name));
  return (
    summaryProblem(summary) ??
    (stray === undefined ? undefined : `the tag @${stray.name} is not allowed`) ??
    seeProblem(tags)
  );
}
