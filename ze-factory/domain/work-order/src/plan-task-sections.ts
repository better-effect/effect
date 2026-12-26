import { planHeadingsOf } from './measure-kit.ts';
import { EMPTY_SECTIONS_TITLE } from './plan-task-text.ts';

const HOW_SECTION: Readonly<RegExp> = Object.freeze(/^## .*\bHow\b/u);
const FILE_BLOCK: Readonly<RegExp> = Object.freeze(/^### .*(?:\/|\w\.\w)/u);
const DOCUMENT: Readonly<RegExp> = Object.freeze(/\.(?:mdx?|txt)$/u);
const DATA: Readonly<RegExp> = Object.freeze(/\.jsonc?$/u);
const TEST: Readonly<RegExp> = Object.freeze(
  /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:test|tests|__tests__)\//u,
);
const SCRIPT: Readonly<RegExp> = Object.freeze(/\.[cm]?[jt]sx?$/u);
const BASE_LINE: Readonly<RegExp> = Object.freeze(/^\s*(?:[-*]\s*)?(?:\*\*)?Base:.*$/u);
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
  const files = planHeadingsOf(text.replaceAll('\r\n', '\n')).map(({ path }) => path);
  return files.length === blocks && blocks > 0 ? files : undefined;
}

export function needsProof(text: string): boolean {
  return listedFiles(text)?.some((file) => SCRIPT.test(file)) ?? true;
}

export function isNotNeeded(text: string): boolean {
  return NOT_NEEDED.test(text) && planHeadingsOf(text).length === 0;
}

function withoutOwn(text: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${EMPTY_SECTIONS_TITLE}`);
  if (start === -1) return text;
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => /^#{1,2} /u.test(line));
  const rest = end === -1 ? [] : after.slice(end);
  return `${[...lines.slice(0, start), ...rest].join('\n').trimEnd()}\n`;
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
  const lines = empty.map(({ name, why }) => `- ${name}: none. The plan lists only ${why}.`);
  return {
    text: `${text.trimEnd()}\n\n## ${EMPTY_SECTIONS_TITLE}\n\n${lines.join('\n')}\n`,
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
