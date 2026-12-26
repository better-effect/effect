import { planHeadingsOf } from './measure-kit.ts';
import { EMPTY_SECTIONS_END, EMPTY_SECTIONS_TITLE } from './plan-task-text.ts';

const BEGIN_LINE = `## ${EMPTY_SECTIONS_TITLE}`;
const HOW_SECTION: Readonly<RegExp> = Object.freeze(/^## .*\bHow\b/u);
const FILE_BLOCK: Readonly<RegExp> = Object.freeze(/^#{3,6} .*(?:\/|\w\.\w)/u);
const PROSE_TITLE: Readonly<RegExp> = Object.freeze(/^(?!(?:Docker|Make)file$)[A-Z][a-z]+$/u);
const DOCUMENT: Readonly<RegExp> = Object.freeze(/\.(?:mdx?|txt)$/u);
const DATA: Readonly<RegExp> = Object.freeze(/\.jsonc?$/u);
const TEST: Readonly<RegExp> = Object.freeze(
  /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:test|tests|__tests__)\//u,
);
const PURE_TEXT: Readonly<RegExp> = Object.freeze(
  /^(?!(?:docs|packages|website)\/).*\.(?:md|txt|csv)$/u,
);
const BASE_LINE: Readonly<RegExp> = Object.freeze(
  /^(?:\*\*)?Base:(?:\*\*)?\s*`?[0-9a-f]{7,40}`?\s*$/u,
);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/u);
const NOT_NEEDED: Readonly<RegExp> = Object.freeze(
  /^(?:#+\s*)?(?:(?:plan )?conclusion:?\s*)?(?:this issue is )?not needed\b/imu,
);

interface EmptySection {
  readonly name: string;
  readonly only: readonly Readonly<RegExp>[];
  readonly why: string;
}

const EMPTY_SECTIONS: readonly EmptySection[] = Object.freeze([
  Object.freeze({
    name: 'Hostile input',
    only: Object.freeze([DOCUMENT, DATA, TEST]),
    why: 'documents, data and tests',
  }),
  Object.freeze({
    name: 'Input forms',
    only: Object.freeze([DOCUMENT, DATA, TEST]),
    why: 'documents, data and tests',
  }),
  Object.freeze({
    name: 'Near misses',
    only: Object.freeze([DOCUMENT, TEST]),
    why: 'documents and tests',
  }),
  Object.freeze({
    name: 'Interruptions',
    only: Object.freeze([DOCUMENT, DATA, TEST]),
    why: 'documents, data and tests',
  }),
  Object.freeze({
    name: 'Unconverted files',
    only: Object.freeze([DOCUMENT, DATA]),
    why: 'documents and data',
  }),
  Object.freeze({ name: 'RED files', only: Object.freeze([DOCUMENT]), why: 'documents' }),
]);

export function listedFiles(text: string): readonly string[] | undefined {
  let inHow = false;
  let blocks = 0;
  for (const line of text.split(/\r?\n/u)) {
    if (line.startsWith('## ')) inHow = HOW_SECTION.test(line);
    if (inHow && FILE_BLOCK.test(line)) blocks += 1;
  }
  const files = planHeadingsOf(text.replaceAll('\r\n', '\n'))
    .map(({ path }) => path)
    .filter((file) => !PROSE_TITLE.test(file));
  return files.length === blocks && blocks > 0 ? files : undefined;
}

export function needsProof(text: string): boolean {
  return listedFiles(text)?.every((file) => PURE_TEXT.test(file)) !== true;
}

export function isNotNeeded(text: string): boolean {
  return NOT_NEEDED.test(text) && planHeadingsOf(text).length === 0;
}

function ownLineOf({ name, why }: EmptySection): string {
  return `- ${name}: none. The plan lists only ${why}.`;
}

const OWN_LINES: readonly string[] = Object.freeze(EMPTY_SECTIONS.map(ownLineOf));

function withoutOwn(text: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(BEGIN_LINE);
  const end = lines.indexOf(EMPTY_SECTIONS_END, start);
  if (start === -1 || end === -1) return text;
  const inside = lines.slice(start + 1, end).filter((line) => !OWN_LINES.includes(line));
  return [lines.slice(0, start), inside, lines.slice(end + 1)]
    .map((part) => part.join('\n').replaceAll(/^\n+|\s+$/gu, ''))
    .filter((part) => part !== '')
    .join('\n\n')
    .concat('\n');
}

function hasSection(text: string, name: string): boolean {
  return text
    .split('\n')
    .some((line) => line.replace(/^(?:#+|[-*])?\s*(?:\*\*)?/u, '').startsWith(name));
}

export interface FilledBody {
  readonly text: string;
  readonly written: readonly string[];
}

export function withEmptySections(body: string): FilledBody {
  const text = withoutOwn(body);
  const files = listedFiles(text);
  if (files === undefined) return { text, written: [] };
  const empty = EMPTY_SECTIONS.filter(
    ({ name, only }) =>
      !hasSection(text, name) && files.every((file) => only.some((kind) => kind.test(file))),
  );
  if (empty.length === 0) return { text, written: [] };
  return {
    text: `${text.trimEnd()}\n\n${BEGIN_LINE}\n\n${empty.map(ownLineOf).join('\n')}\n\n${EMPTY_SECTIONS_END}\n`,
    written: empty.map(({ name }) => name),
  };
}

export function withBaseLine(text: string, sha: string): string {
  let fenced = false;
  const lines = text.split('\n').filter((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    return fenced || !BASE_LINE.test(line);
  });
  return `Base: ${sha}\n\n${lines.join('\n').trimStart()}`;
}
