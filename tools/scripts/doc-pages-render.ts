import { NamedError, panic } from '@better-effect/core';
import { posix } from 'node:path';
import {
  API_URL_PREFIX,
  DOCS_FOLDER,
  EXAMPLES_HEADING,
  EXAMPLES_PLACEHOLDER,
  MISSING_SUMMARY,
  NAME_SEPARATOR_PATTERN,
  PAGE_NAME_PATTERN,
  PAGE_SUFFIX,
  SECTION_HEADING_PATTERN,
  SIGNATURE_FENCE,
  TYPE_ONLY_NOTICE,
  WINDOWS_DEVICE_NAMES,
  WORD_BOUNDARY_PATTERN,
  WORD_JOINER,
} from './doc-pages-model.ts';
import type { Page, PageSet, PageSpec } from './doc-pages-model.ts';

const MIN_FENCE = 3;
const BLANK = '';
const NEWLINE = '\n';
const CARRIAGE = '\r';
const TITLE_PREFIX = '# ';
const SECTION_PREFIX = '## ';
const NO_TITLE = 'the page has no title line';

export class PageTitleError extends NamedError('PageTitleError')<{ readonly message: string }> {}

interface Fence {
  readonly char: string;
  readonly length: number;
}

function longestRun(text: string, char: string): number {
  const runs = [...text.matchAll(new RegExp(`${char === '`' ? '`' : char}+`, 'gu'))];
  return Math.max(0, ...runs.map((run) => run[0].length));
}

function headingName(line: string): string | undefined {
  return SECTION_HEADING_PATTERN.exec(line)?.[1];
}

function titleName(line: string): string | undefined {
  return line.startsWith(TITLE_PREFIX) ? line.slice(TITLE_PREFIX.length) : undefined;
}

function strip(line: string): string {
  return line.endsWith(CARRIAGE) ? line.slice(0, -1) : line;
}

function fencedLines(lines: readonly string[]): readonly boolean[] {
  const flags: boolean[] = [];
  let open: string | undefined;
  for (let index = 0; index < lines.length; index += 1) {
    const bare = strip(lines[index] ?? '');
    const run = open === undefined ? dtsOpening(bare) : undefined;
    if (open === undefined && run !== undefined && closesLater(lines, index, run)) open = run;
    else if (open !== undefined && bare.trim() === open) open = undefined;
    flags.push(open !== undefined);
  }
  return flags;
}

function namesOfLines(lines: readonly string[]): readonly string[] {
  const fenced = fencedLines(lines);
  return lines
    .map((line, index) =>
      fenced[index] === true
        ? undefined
        : ((index === 0 ? titleName(line) : undefined) ?? headingName(line)),
    )
    .filter((name) => name !== undefined);
}

export function namesOnPage(text: string): readonly string[] {
  const head = generatedPartOf(text);
  return head === undefined ? [] : namesOfLines(head.split(NEWLINE).map(strip));
}

function closesLater(lines: readonly string[], from: number, run: string): boolean {
  return lines.slice(from + 1).some((line) => strip(line).trim() === run);
}

function dtsOpening(line: string): string | undefined {
  return /^(`{3,})dts$/u.exec(strip(line))?.[1];
}

export function generatedPartOf(text: string): string | undefined {
  const lines = text.split(NEWLINE);
  let open: string | undefined;
  let at = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const bare = strip(line);
    if (open === undefined) {
      const run = dtsOpening(line);
      if (run !== undefined && closesLater(lines, index, run)) open = run;
      else if (bare === EXAMPLES_HEADING) return text.slice(0, at);
    } else if (bare.trim() === open) {
      open = undefined;
    }
    at += line.length + NEWLINE.length;
  }
  return undefined;
}

export function examplesOf(text: string): string | undefined {
  const head = generatedPartOf(text);
  return head === undefined ? undefined : text.slice(head.length);
}

export function titleOf(text: string): string {
  const [first = ''] = text.split(NEWLINE);
  const name = titleName(strip(first));
  if (name === undefined) panic(new PageTitleError({ message: NO_TITLE }));
  return name;
}

export function isPlaceholderExamples(examples: string): boolean {
  return examples === `${EXAMPLES_HEADING}${NEWLINE}${NEWLINE}${EXAMPLES_PLACEHOLDER}${NEWLINE}`;
}

const ORDERED_MARK = /^(\d{1,9})[.)]\s/u;

export function firstSentence(text: string): string {
  const skip = ORDERED_MARK.exec(text)?.[0].length ?? 0;
  const at = text.slice(skip).search(/[.?!](?=\s|$)/u);
  return at === -1 ? text.trim() : text.slice(0, skip + at + 1).trim();
}

function escapeFence(line: string): string | undefined {
  const run = /^([`~])\1{2,}/u.exec(line)?.[0];
  if (run === undefined) return undefined;
  const char = run[0] ?? '`';
  return line.slice(run.length).includes(char.repeat(run.length))
    ? undefined
    : char.repeat(run.length).replaceAll(char, `\\${char}`) + line.slice(run.length);
}

function escapeOrdered(line: string): string | undefined {
  const match = /^(\d{1,9})([.)])(?=\s|$)/u.exec(line);
  if (match === null) return undefined;
  const digits = match[1] ?? '';
  const mark = match[2] ?? '';
  return `${digits}\\${mark}${line.slice(match[0].length)}`;
}

function escapeOpener(line: string): string | undefined {
  const opener =
    /^(#{1,6}(?=\s|$)|>(?=\s|$)|[-+*](?=\s|$)|\[[^\]]+\]:|<|---+$|\*\*\*+$|___+$)/u.exec(line)?.[1];
  return opener === undefined ? undefined : `\\${line}`;
}

function firstSentenceOfPage(summary: string): string {
  const sentence = firstSentence(summary);
  return sentence === '' ? MISSING_SUMMARY : sentence;
}

const SUMMARY_TOKEN =
  /\\[!-/:-@[-`{-~]|(`+)(?!`).*?[^`]\1(?!`)|`+|\{@link(?:code|plain)?\s+(?:([^\s{}|`]+)\s*(?:\|\s*([^{}|]*?)\s*)?|([^\s{}|`<]+)\s+([^{}|]+?)\s*)\}|(<)(?=[A-Za-z/!?])|./gsu;
const BACKTICKS_ONLY = /^`+$/u;

function encodeLink(name: string, label = ''): string {
  const code = `\`${name}\``;
  return label === '' ? code : `${encodeSummary(label)} (${code})`;
}

function encodeToken(match: RegExpExecArray): string {
  const name = match[2] ?? match[4];
  const opener = match[6];
  if (opener !== undefined) return `\\${opener}`;
  if (name !== undefined) return encodeLink(name, match[3] ?? match[5]);
  return BACKTICKS_ONLY.test(match[0]) ? match[0].replaceAll('`', '\\`') : match[0];
}

function encodeSummary(text: string): string {
  let line = '';
  for (const match of text.matchAll(SUMMARY_TOKEN)) {
    const piece = encodeToken(match);
    const joins = line.endsWith('`') && piece.startsWith('`');
    line += joins ? ` ${piece}` : piece;
  }
  return line;
}

function paragraphOf(summary: string): string {
  const sentence = encodeSummary(firstSentenceOfPage(summary));
  return escapeFence(sentence) ?? escapeOrdered(sentence) ?? escapeOpener(sentence) ?? sentence;
}

function signatureOf(spec: PageSpec): string {
  return spec.signature.join(`${NEWLINE}${NEWLINE}`);
}

function fenceFor(specs: readonly PageSpec[]): Fence {
  const longest = Math.max(...specs.map((entry) => longestRun(entry.signature.join(NEWLINE), '`')));
  return { char: '`', length: Math.max(MIN_FENCE, longest + 1) };
}

function sectionBody(spec: PageSpec, fence: Fence): readonly string[] {
  const marker = fence.char.repeat(fence.length);
  return [
    paragraphOf(spec.summary),
    ...(spec.typeOnly ? [BLANK, TYPE_ONLY_NOTICE] : []),
    BLANK,
    `${marker}${SIGNATURE_FENCE}`,
    signatureOf(spec),
    marker,
  ];
}

export function renderPage(page: Page): string {
  const [first, ...rest] = page.specs;
  if (first === undefined) return '';
  const fence = fenceFor(page.specs);
  const multi = rest.length > 0;
  const sections = page.specs.map((spec) => [
    ...(multi ? [`${SECTION_PREFIX}\`${spec.name}\``, BLANK] : []),
    ...sectionBody(spec, fence),
  ]);
  const body = sections.map((section) => section.join(NEWLINE)).join(`${NEWLINE}${NEWLINE}`);
  return [
    `${TITLE_PREFIX}${page.title}`,
    BLANK,
    body,
    BLANK,
    EXAMPLES_HEADING,
    BLANK,
    EXAMPLES_PLACEHOLDER,
    '',
  ].join(NEWLINE);
}

export function isSupportedPageName(name: string): boolean {
  if (!PAGE_NAME_PATTERN.test(name)) return false;
  const bare = name.replaceAll('_', '');
  const lower = bare.toLowerCase();
  return bare !== '' && !WINDOWS_DEVICE_NAMES.includes(lower);
}

export function pageFileName(name: string): string | undefined {
  if (!isSupportedPageName(name)) return undefined;
  const words = name
    .split(NAME_SEPARATOR_PATTERN)
    .flatMap((part) => part.split(WORD_BOUNDARY_PATTERN))
    .filter((part) => part !== '')
    .map((part) => part.toLowerCase());
  return `${words.join(WORD_JOINER).replaceAll(/^-+|-+$/gu, '')}${PAGE_SUFFIX}`;
}

export function pageFileNameFor(pages: readonly Page[], exportName: string): string | undefined {
  return pages.find((page) => page.specs.some((spec) => spec.name === exportName))?.fileName;
}

export function isInsideFolder(folder: string, destination: string): boolean {
  return posix.dirname(destination) === folder && posix.basename(destination) !== DOCS_FOLDER;
}

export function pageURLPath(packageName: string, name: string): string {
  const slash = packageName.indexOf('/');
  const bare =
    packageName.startsWith('@') && slash !== -1 ? packageName.slice(slash + 1) : packageName;
  return `${API_URL_PREFIX}/${bare}/${name}`;
}

interface Group {
  readonly fileName: string;
  readonly specs: readonly PageSpec[];
}

function groupOf(fileName: string, specs: readonly PageSpec[]): Group {
  return { fileName, specs };
}

function pairOf(group: readonly PageSpec[]): readonly PageSpec[] | undefined {
  const functions = group.filter((spec) => spec.kind === 'function');
  const types = group.filter((spec) => spec.kind === 'type');
  const [fn] = functions;
  const [type] = types;
  return functions.length === 1 && types.length === 1 && fn !== undefined && type !== undefined
    ? [fn, type]
    : undefined;
}

function shareProblem(group: Group): string {
  const names = group.specs.map((spec) => spec.name).toSorted();
  return `exports ${names.join(', ')} share the page file ${group.fileName}; each file needs one export, or one function and its type (DL-265)`;
}

function pageOf(group: Group): Page {
  const [fn] = group.specs;
  const pair = pairOf(group.specs);
  return pair === undefined
    ? { fileName: group.fileName, title: fn?.name ?? '', specs: group.specs }
    : { fileName: group.fileName, title: pair[0]?.name ?? '', specs: pair };
}

function mergeByName(groups: Map<string, PageSpec[]>): Map<string, PageSpec[]> {
  const merged = new Map<string, PageSpec[]>();
  for (const [fileName, specs] of groups) {
    const target = [...merged].find(([, existing]) =>
      existing.some((spec) =>
        specs.some((other) => other.name.toLowerCase() === spec.name.toLowerCase()),
      ),
    );
    if (target === undefined) {
      merged.set(fileName, specs);
      continue;
    }
    merged.set(target[0], [...target[1], ...specs]);
  }
  return merged;
}

function fileNameOf(group: readonly PageSpec[]): string {
  const [fn] = group.filter((spec) => spec.kind === 'function');
  const source = fn ?? group[0];
  return source === undefined ? '' : (pageFileName(source.name) ?? '');
}

export function buildPages(specs: readonly PageSpec[]): PageSet {
  const problems: string[] = [];
  const groups = new Map<string, PageSpec[]>();
  for (const spec of specs) {
    const fileName = pageFileName(spec.name);
    if (fileName === undefined) {
      problems.push(
        `export ${spec.name} has no page: its name is not a plain identifier (letters, digits, _ and $) or is a reserved file name`,
      );
      continue;
    }
    groups.set(fileName, [...(groups.get(fileName) ?? []), spec]);
  }
  const merged = mergeByName(groups);
  const unsorted: Page[] = [];
  for (const fileName of [...merged.keys()].toSorted()) {
    const group = groupOf(fileName, merged.get(fileName) ?? []);
    if (group.specs.length === 1 || pairOf(group.specs) !== undefined) {
      const page = pageOf(group);
      unsorted.push({ ...page, fileName: fileNameOf(page.specs) });
    } else {
      problems.push(shareProblem({ fileName: fileNameOf(group.specs), specs: group.specs }));
    }
  }
  const pages = unsorted.toSorted((left, right) => (left.fileName < right.fileName ? -1 : 1));
  return { pages, problems };
}
