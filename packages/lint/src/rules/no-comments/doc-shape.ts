import { isHttpsLink } from './links.ts';

export const DOC_BLOCK_FORM: RegExp = Object.freeze(/^\*(?!\*)\s*\S/);

export const MIRRORS_DOC_TAG = 'mirrors';

export const ALLOWED_DOC_TAGS: ReadonlySet<string> = new Set([
  'deprecated',
  'internal',
  MIRRORS_DOC_TAG,
  'see',
]);

export type DocShapeProblem =
  | 'noSummary'
  | 'moreThanOneSentence'
  | 'noSee'
  | 'twoSee'
  | 'seeNotHttps'
  | 'noMirrorsTarget'
  | 'afterMirrorsTarget'
  | 'twoMirrors';

export const DOC_SHAPE_PROBLEMS: Readonly<Record<DocShapeProblem, string>> = Object.freeze({
  noSummary: 'it has no summary sentence',
  moreThanOneSentence: 'its summary is more than one sentence',
  noSee: 'it has no @see link',
  twoSee: 'it has more than one @see link',
  seeNotHttps: 'its @see is not an https link',
  noMirrorsTarget: 'its @mirrors tag names no target (write "@mirrors <package or host>")',
  afterMirrorsTarget: 'text follows the target of its @mirrors tag',
  twoMirrors: 'it has more than one @mirrors tag',
});

const MIRROR_TARGET =
  '(?:[A-Za-z0-9][A-Za-z0-9._:/-]*|@[a-z0-9~-][a-z0-9._~-]*/[a-z0-9~-][a-z0-9._~-]*)';
const TAG_FORM = Object.freeze(
  new RegExp(
    `(?:^|\\s)@(?:(${MIRRORS_DOC_TAG})(?![A-Za-z])(?:[^\\S\\n\\r]+(${MIRROR_TARGET})(?=\\s|$))?|([A-Za-z]+))`,
  ),
);
const SENTENCE_BREAK = Object.freeze(/[.!?]\s/);
const BLANK_LINE = Object.freeze(/\n\s*\n/);
const LINE_PREFIX = Object.freeze(/^\s*\*? ?/);
const PLAIN_LINK = Object.freeze(
  /\{@link(?:code|plain)?[ \t]+[A-Za-z_$][\w$-]*(?:[ \t]*\.[ \t]*[A-Za-z_$][\w$]*)*(?:#[A-Za-z_$][\w$-]*)*(?![\w$-])(?:(?:[ \t]*(?:[|:(),;[\]=+*!?%&^~<>-]|\/(?![/*])|"[^"}$\\\n\r]*"|'[^'}$\\\n\r]*'|`[^`}$\\\n\r]*`)|[ \t]+[\w$])[^}@\\\n\r]*|[ \t]*)\}/,
);
const TAG_CHARACTER = Object.freeze(/[^@`]|`[^`\n\r]*[`\n\r]/);
const BLOCK_TAG = Object.freeze(/(?<![^ \t\n\r])@(?:deprecated|internal|see(?=[ \t]+https:\/\/))/);
const MIRROR_PREFIX = Object.freeze(
  new RegExp(
    `^(?:${PLAIN_LINK.source}|[^@])*(?:${BLOCK_TAG.source}(?:${PLAIN_LINK.source}|${TAG_CHARACTER.source})*)*$`,
  ),
);
const UNUSUAL_SPACE = Object.freeze(/[^\S \t\n\r]/);
const MIRROR_MENTION = `@${MIRRORS_DOC_TAG}`;

interface CommentText {
  readonly type: string;
  readonly value: string;
}

interface Tag {
  readonly name: string;
  readonly start: number;
  readonly value: string;
  readonly target: string | undefined;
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
    return {
      name: match[1] ?? match[3] ?? '',
      start,
      value: text.slice(from, to).trim(),
      target: match[2],
    };
  });
}

function excuses(value: string, text: string, mirror: Tag): boolean {
  const at = value.lastIndexOf(MIRROR_MENTION);
  if (at < 0) return false;
  const end = text[mirror.start] === '@' ? mirror.start : mirror.start + 1;
  return !UNUSUAL_SPACE.test(value.slice(0, at)) && MIRROR_PREFIX.test(text.slice(0, end));
}

function mirrorsProblem(mirrors: readonly Tag[]): string | undefined {
  if (mirrors.length > 1) return DOC_SHAPE_PROBLEMS.twoMirrors;
  const mirror = mirrors[0];
  if (mirror === undefined) return undefined;
  if (mirror.target === undefined) return DOC_SHAPE_PROBLEMS.noMirrorsTarget;
  return mirror.value.length === 0 ? undefined : DOC_SHAPE_PROBLEMS.afterMirrorsTarget;
}

function seeProblem(tags: readonly Tag[], mirrored: boolean): string | undefined {
  const sees = tags.filter((tag) => tag.name === 'see');
  if (sees.length === 0) return mirrored ? undefined : DOC_SHAPE_PROBLEMS.noSee;
  if (sees.length > 1) return DOC_SHAPE_PROBLEMS.twoSee;
  return isHttpsLink(sees[0]?.value ?? '') ? undefined : DOC_SHAPE_PROBLEMS.seeNotHttps;
}

function summaryProblem(summary: string, mirrored: boolean): string | undefined {
  if (summary === '') return mirrored ? undefined : DOC_SHAPE_PROBLEMS.noSummary;
  return BLANK_LINE.test(summary) || SENTENCE_BREAK.test(summary)
    ? DOC_SHAPE_PROBLEMS.moreThanOneSentence
    : undefined;
}

export function seeValuesOf(value: string): readonly string[] {
  return tagsOf(bodyOf(value))
    .filter((tag) => tag.name === 'see')
    .map((tag) => tag.value);
}

export interface DocShapeFinding {
  readonly messageId: 'docShape' | 'mirrorsShape';
  readonly problem: string;
}

export function docShapeFinding(value: string): DocShapeFinding | undefined {
  const text = bodyOf(value);
  const tags = tagsOf(text);
  const mirrors = tags.filter((tag) => tag.name === MIRRORS_DOC_TAG);
  const mirrored = mirrors.some((mirror) => excuses(value, text, mirror));
  const summary = text.slice(0, tags[0]?.start ?? text.length).trim();
  const stray = tags.find((tag) => !ALLOWED_DOC_TAGS.has(tag.name));
  const blockProblem =
    summaryProblem(summary, mirrored) ??
    (stray === undefined ? undefined : `the tag @${stray.name} is not allowed`);
  if (blockProblem !== undefined) return { messageId: 'docShape', problem: blockProblem };
  const mirrorProblem = mirrorsProblem(mirrors);
  if (mirrorProblem !== undefined) return { messageId: 'mirrorsShape', problem: mirrorProblem };
  const linkProblem = seeProblem(tags, mirrored);
  return linkProblem === undefined ? undefined : { messageId: 'docShape', problem: linkProblem };
}
