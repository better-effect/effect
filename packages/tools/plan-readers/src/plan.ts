import path from 'node:path';

export interface Plan {
  readonly listed: readonly string[];
  readonly staysGreen: readonly string[];
  readonly unparsed: readonly string[];
}

const HEADING: Readonly<RegExp> = Object.freeze(/^(#{1,6})\s+(.*)$/);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/);
const HOW_TITLE: Readonly<RegExp> = Object.freeze(/\bHow\b/);
const TITLE_PREFIX: Readonly<RegExp> = Object.freeze(/^[^\p{L}]+/u);
const READERS_TITLE: Readonly<RegExp> = Object.freeze(/^Readers\b/);
const ITEM_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+[.)]\s+/);
const SECTION_LEVEL = 2;
const BLOCK_LEVEL = 3;
const GROUP_LIMIT = 4;
const LABEL: Readonly<RegExp> = Object.freeze(/^[A-Za-z][A-Za-z ]*:\s+/);
const NOTE: Readonly<RegExp> = Object.freeze(/\s+\([^()]*\)|\([^()]*\)\s*$/);
const SEPARATOR: Readonly<RegExp> = Object.freeze(/,\s*|\s+and\s+/);
const EXTENSION: Readonly<RegExp> = Object.freeze(/\.[A-Za-z0-9]+$/);
const LINE_SUFFIX: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/);
const SPACE: Readonly<RegExp> = Object.freeze(/\s/);
const BRACE: Readonly<RegExp> = Object.freeze(/[{}]/);
const FILE_LINE: Readonly<RegExp> = Object.freeze(/^\s*- \[[ xX]\]\s/);
const BLOCK_LABEL: Readonly<RegExp> = Object.freeze(
  /^(?:[-*+]\s+)?(?:\*\*)?((?:Who|What|Where|When|Why|How)(?:\/(?:Who|What|Where|When|Why|How))*)(?:\*\*)?:/,
);
const WHAT_LABEL = 'What';
const PLAIN_NAME: Readonly<RegExp> = Object.freeze(/^[A-Za-z_$][\w$]*$/);
const LIST_ITEM: Readonly<RegExp> = Object.freeze(/^\s*[-*]\s+(.*)$/);
const WORD_TEXT: Readonly<RegExp> = Object.freeze(/[\p{L}\p{N}]/u);

interface Title {
  readonly level: number;
  readonly text: string;
}

interface Sections {
  readonly headings: Title[];
  readonly fileLines: string[];
  readonly readerLines: string[];
}

interface Position {
  inHow: boolean;
  inReaders: boolean;
}

interface Heading {
  readonly paths: readonly string[];
  readonly unparsed: boolean;
}

function titleOf(line: string): Title | undefined {
  const found = HEADING.exec(line);
  if (found === null) return undefined;
  return { level: (found[1] ?? '').length, text: (found[2] ?? '').trim() };
}

function unfenced(text: string): readonly string[] {
  const kept: string[] = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept;
}

function enter(title: Title, position: Position, sections: Sections): void {
  if (title.level <= SECTION_LEVEL) position.inHow = HOW_TITLE.test(title.text);
  position.inReaders = READERS_TITLE.test(title.text.replace(TITLE_PREFIX, ''));
  if (position.inHow && !position.inReaders && title.level >= BLOCK_LEVEL) {
    sections.headings.push(title);
  }
}

function sectionsOf(text: string): Sections {
  const sections: Sections = { headings: [], fileLines: [], readerLines: [] };
  const position: Position = { inHow: false, inReaders: false };
  for (const line of unfenced(text)) {
    const title = titleOf(line);
    if (title !== undefined) enter(title, position, sections);
    else if (position.inReaders) sections.readerLines.push(line);
    else if (position.inHow && FILE_LINE.test(line)) sections.fileLines.push(line);
  }
  return sections;
}

function isPathShaped(part: string): boolean {
  if (part === '' || SPACE.test(part)) return false;
  return part.includes('/') || EXTENSION.test(part);
}

function withoutLine(part: string): string {
  return part.replace(LINE_SUFFIX, '');
}

function withoutNotes(value: string): string {
  let rest = value;
  while (NOTE.test(rest)) rest = rest.replace(NOTE, '');
  return rest;
}

function expandGroups(value: string): string {
  let expanded = value;
  for (let pass = 0; pass < GROUP_LIMIT; pass += 1) {
    expanded = expanded.replaceAll(
      /([^\s{},]*)\{([^{}]*)\}((?:[^\s{},]|\{[^{}]*\})*)/g,
      (_match: string, before: string, inside: string, after: string) =>
        inside
          .split(',')
          .map((part) => `${before}${part.trim()}${after}`)
          .join(', '),
    );
  }
  return expanded;
}

function folderFor(parts: readonly string[], position: number): string | undefined {
  const before = parts.slice(0, position).findLast((part) => part.includes('/'));
  const near = before ?? parts.slice(position + 1).find((part) => part.includes('/'));
  return near === undefined ? undefined : path.posix.dirname(near);
}

function fullPath(
  parts: readonly string[],
  position: number,
  tracked: ReadonlySet<string>,
): string {
  const part = parts[position] ?? '';
  if (part.includes('/') || tracked.has(part)) return part;
  const folder = folderFor(parts, position);
  return folder === undefined ? part : path.posix.join(folder, part);
}

function matched(entry: string, tracked: ReadonlySet<string>): readonly string[] {
  if (!entry.includes('*')) return [entry];
  const found = [...tracked].filter((file) => path.posix.matchesGlob(file, entry));
  return found.length === 0 ? [entry] : found.toSorted();
}

function isNamedFile(part: string, level: number): boolean {
  return level === BLOCK_LEVEL || EXTENSION.test(part);
}

function readHeading({ level, text }: Title, tracked: ReadonlySet<string>): Heading {
  const plain = text.replaceAll('`', '').trim().replace(ITEM_NUMBER, '').replace(LABEL, '');
  const value = expandGroups(withoutNotes(plain));
  const parts = value
    .split(SEPARATOR)
    .map((part) => withoutLine(part.trim()))
    .filter((part) => isPathShaped(part) && isNamedFile(part, level));
  if (BRACE.test(value)) return { paths: [], unparsed: parts.length > 0 };
  const paths = parts.flatMap((_part, position) =>
    matched(fullPath(parts, position, tracked), tracked),
  );
  return { paths, unparsed: false };
}

function codePaths(line: string): readonly string[] {
  return [...line.matchAll(/`([^`]+)`/g)]
    .map((found) => withoutLine(found[1] ?? ''))
    .filter((part) => isPathShaped(part));
}

function readerOf(line: string): string | undefined {
  const item = LIST_ITEM.exec(line)?.[1];
  if (item === undefined) return undefined;
  for (const found of item.matchAll(/`([^`]+)`|([^\s`]+)/g)) {
    const candidate = withoutLine((found[1] ?? found[2] ?? '').replace(/[.,:;]+$/, ''));
    if (!isPathShaped(candidate)) continue;
    const rest = item.slice(found.index + found[0].length);
    return WORD_TEXT.test(rest) ? candidate : undefined;
  }
  return undefined;
}

export interface PlanBlock {
  readonly paths: readonly string[];
  readonly names: ReadonlySet<string>;
}

interface OpenBlock {
  readonly heading: Title;
  readonly lines: string[];
}

function openedBy(title: Title, position: Position): OpenBlock | undefined {
  if (title.level <= SECTION_LEVEL) position.inHow = HOW_TITLE.test(title.text);
  const readers = READERS_TITLE.test(title.text.replace(TITLE_PREFIX, ''));
  const isBlock = position.inHow && !readers && title.level >= BLOCK_LEVEL;
  return isBlock ? { heading: title, lines: [] } : undefined;
}

function blockLines(text: string): readonly OpenBlock[] {
  const blocks: OpenBlock[] = [];
  const position: Position = { inHow: false, inReaders: false };
  let open: OpenBlock | undefined;
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced;
    const title = fenced ? undefined : titleOf(line);
    if (title === undefined) {
      open?.lines.push(line);
    } else {
      open = openedBy(title, position);
      if (open !== undefined) blocks.push(open);
    }
  }
  return blocks;
}

function whatText(lines: readonly string[]): string {
  let inside = false;
  const kept = lines.filter((line) => {
    const labels = BLOCK_LABEL.exec(line)?.[1];
    if (labels !== undefined) inside = labels.split('/').includes(WHAT_LABEL);
    return inside;
  });
  return kept.join('\n');
}

function namesInCode(text: string): ReadonlySet<string> {
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  const fenced = [...text.matchAll(fence)].map((found) => found[1] ?? '');
  const spans = [...text.replaceAll(fence, '').matchAll(/`([^`\n]+)`/g)].map(
    (found) => found[1] ?? '',
  );
  return new Set([...fenced, ...spans].flatMap((code) => code.match(/[A-Za-z_$][\w$]*/g) ?? []));
}

export function planBlocks(text: string, tracked: ReadonlySet<string>): readonly PlanBlock[] {
  return blockLines(text).map(({ heading, lines }) => ({
    paths: readHeading(heading, tracked).paths,
    names: namesInCode(whatText(lines)),
  }));
}

export function settledNames(text: string): ReadonlySet<string> {
  const names = sectionsOf(text).readerLines.flatMap((line) => {
    const found = /^`([^`]+)`(.*)$/.exec(LIST_ITEM.exec(line)?.[1] ?? '');
    const [, name = '', reason = ''] = found ?? [];
    return PLAIN_NAME.test(name) && WORD_TEXT.test(reason) ? [name] : [];
  });
  return new Set(names);
}

export function parsePlan(text: string, tracked: ReadonlySet<string>): Plan {
  const sections = sectionsOf(text);
  const listed: string[] = [];
  const unparsed: string[] = [];
  for (const heading of sections.headings) {
    const read = readHeading(heading, tracked);
    listed.push(...read.paths);
    if (read.unparsed) unparsed.push(heading.text);
  }
  listed.push(...sections.fileLines.flatMap((line) => codePaths(line)));
  const staysGreen = sections.readerLines
    .map((line) => readerOf(line))
    .filter((reader) => reader !== undefined);
  return { listed: [...new Set(listed)], staysGreen: [...new Set(staysGreen)], unparsed };
}
