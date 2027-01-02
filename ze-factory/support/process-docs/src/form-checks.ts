import { section } from './sections.ts';

export interface FolderFiles {
  readonly folder: string;
  readonly files: readonly string[];
}

interface NumberedLine {
  readonly at: number;
  readonly line: string;
}

interface Fence {
  readonly mark: string;
  readonly base: number;
}

interface Scan {
  fence: Fence | undefined;
  paragraph: boolean;
  readonly lists: number[];
}

const TITLE = Object.freeze(/^# \S/u);
const SECOND_TITLE = Object.freeze(/^ {0,3}#[ \t]+\S/u);
const INDENT = Object.freeze(/^[ \t]*/u);
const CODE_INDENT = 4;
const FENCE_OPEN = Object.freeze(/^(?:(`{3,})[^`]*$|(~{3,}))/u);
const FENCE_CLOSE = Object.freeze(/^(`{3,}|~{3,})[ \t]*$/u);
const HEADING = Object.freeze(/^#{1,6}(?:[ \t]|$)/u);
const RULE_LINE = Object.freeze(/^(?:[-=_*][ \t]*){3,}$/u);
const LIST_MARKER = Object.freeze(/^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/u);
const inlineCode = (): RegExp => /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/gu;
const BORDERED_ROW = Object.freeze(/^\s*\|.*\|\s*$/u);
const CELL_BAR = Object.freeze(/(?<!\\)\|/u);
const edgeBars = (): RegExp => /^\||(?<!\\)\|$/gu;
const SEPARATOR_CELL = Object.freeze(/^\s*:?-+:?\s*$/u);
const STEP_NUMBER = Object.freeze(/^(\d+)\. /u);
const LIST_STEP = Object.freeze(/^\s*(?:-|\d+\.)[ \t]+\S/u);
const NAME_STEM = Object.freeze(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
const PLACEHOLDER = Object.freeze(/[<>*{}$…]|\.\.\./u);
const LINE_OR_ANCHOR = Object.freeze(/(?::\d+|#.*)$/u);
const README = 'README.md';
const ROUTE_TITLE = '# Route: ';
const FLOW_TAGS: readonly string[] = Object.freeze(['when', 'do', 'then']);

function columnsOf(prefix: string): number {
  let at = 0;
  for (const each of prefix) at += each === '\t' ? CODE_INDENT - (at % CODE_INDENT) : 1;
  return at;
}

function fenceMarkOf(content: string): string | undefined {
  const found = FENCE_OPEN.exec(content);
  return found?.[1] ?? found?.[2];
}

const startsBlock = (content: string): boolean =>
  HEADING.test(content) ||
  RULE_LINE.test(content) ||
  LIST_MARKER.test(content) ||
  fenceMarkOf(content) !== undefined;

function isFenced(scan: Scan, indent: number, content: string): boolean {
  const { fence } = scan;
  if (fence === undefined) return false;
  if (content !== '' && indent < fence.base) {
    scan.fence = undefined;
    return false;
  }
  const mark = indent - fence.base < CODE_INDENT ? FENCE_CLOSE.exec(content)?.[1] : undefined;
  if (mark?.startsWith(fence.mark) === true) scan.fence = undefined;
  return true;
}

const baseOf = (scan: Scan): number => scan.lists.at(-1) ?? 0;

const isText = (content: string): boolean =>
  content !== '' && !HEADING.test(content) && !RULE_LINE.test(content);

function openItem(scan: Scan, space: string, marker: string): number {
  const bare = marker.trimEnd();
  const gap = marker.length - bare.length;
  const base = columnsOf(`${space}${gap > 0 && gap <= CODE_INDENT ? marker : `${bare} `}`);
  scan.lists.push(base);
  return base;
}

function openBlock(scan: Scan, space: string, rest: string): boolean {
  const marker = RULE_LINE.test(rest) ? undefined : LIST_MARKER.exec(rest)?.[0];
  const content = rest.slice(marker?.length ?? 0);
  const base = marker === undefined ? baseOf(scan) : openItem(scan, space, marker);
  const mark = fenceMarkOf(content);
  if (mark !== undefined) scan.fence = { mark, base };
  scan.paragraph = mark === undefined && isText(content);
  return mark === undefined || marker !== undefined;
}

function leaveLists(scan: Scan, indent: number, rest: string): void {
  if (scan.paragraph && !startsBlock(rest)) return;
  while (indent < baseOf(scan)) scan.lists.pop();
}

function isLiveLine(scan: Scan, line: string): boolean {
  const space = INDENT.exec(line)?.[0] ?? '';
  const indent = columnsOf(space);
  const rest = line.slice(space.length);
  if (isFenced(scan, indent, rest)) return false;
  if (rest === '') {
    scan.paragraph = false;
    return true;
  }
  leaveLists(scan, indent, rest);
  if (indent - baseOf(scan) >= CODE_INDENT) return scan.paragraph;
  return openBlock(scan, space, rest);
}

export function linesOutsideFences(text: string): readonly NumberedLine[] {
  const scan: Scan = { fence: undefined, paragraph: false, lists: [] };
  return text.split('\n').flatMap((raw, index) => {
    const line = raw.replace(/\r$/u, '');
    return isLiveLine(scan, line) ? [{ at: index + 1, line }] : [];
  });
}

export const isPlaceholder = (named: string): boolean => PLACEHOLDER.test(named);

export function titleProblems(file: string, text: string): readonly string[] {
  const [first, ...rest] = linesOutsideFences(text);
  if (first?.at !== 1 || !TITLE.test(first.line)) return [`${file}:1 is no title line`];
  return rest
    .filter(({ line }) => SECOND_TITLE.test(line))
    .map(({ at }) => `${file}:${String(at)} is a second title`);
}

export function routeTitleProblems(file: string, text: string): readonly string[] {
  return text.startsWith(ROUTE_TITLE) ? [] : [`${file}:1 does not start with "Route:"`];
}

const cellsOf = (line: string): readonly string[] =>
  line.trim().replaceAll(edgeBars(), '').split(CELL_BAR);

function isTableHeader(header: string, separator: string): boolean {
  if (!CELL_BAR.test(header) || !CELL_BAR.test(separator)) return false;
  const columns = cellsOf(separator);
  return (
    columns.length === cellsOf(header).length && columns.every((cell) => SEPARATOR_CELL.test(cell))
  );
}

export function tableProblems(file: string, text: string): readonly string[] {
  const lines = linesOutsideFences(text);
  const row = lines.find(({ at, line }, index) => {
    const next = lines[index + 1];
    return BORDERED_ROW.test(line) || (next?.at === at + 1 && isTableHeader(line, next.line));
  });
  return row === undefined ? [] : [`${file}:${String(row.at)} is a table row`];
}

export function nameProblems(file: string): readonly string[] {
  const folders = file.split('/').slice(1);
  const name = folders.pop() ?? '';
  const named = name === README || NAME_STEM.test(name.replace(/\.md$/u, ''));
  return named && folders.every((folder) => NAME_STEM.test(folder))
    ? []
    : [`${file} is not in lower case with hyphens`];
}

export function stepNumberProblems(file: string, text: string): readonly string[] {
  const steps = (section(text, 'steps') ?? '')
    .split('\n')
    .flatMap((line) => STEP_NUMBER.exec(line.trim())?.[1] ?? []);
  const at = steps.findIndex((step, index) => step !== String(index + 1));
  return at === -1 ? [] : [`${file}: step ${String(at + 1)} has the number ${steps[at] ?? ''}`];
}

export function emptyDoProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'do');
  return body === undefined || linesOutsideFences(body).some(({ line }) => LIST_STEP.test(line))
    ? []
    : [`${file}: the do section has no step`];
}

export function flowTagProblems(file: string, text: string): readonly string[] {
  const prose = linesOutsideFences(text)
    .map(({ line }) => line.replaceAll(inlineCode(), ''))
    .join('\n');
  return FLOW_TAGS.filter((tag) => {
    const open = prose.indexOf(`<${tag}>`);
    return open !== -1 && prose.includes(`</${tag}>`, open);
  }).map((tag) => `${file}: a knowledge file has ${tag} tags`);
}

export function pathProblems(file: string, text: string, input: FolderFiles): readonly string[] {
  const starts = `${input.folder}/`;
  const exists = (named: string): boolean =>
    input.files.some((each) => each === named || each.startsWith(`${named.replace(/\/$/u, '')}/`));
  return text.split('\n').flatMap((line, index) =>
    [...line.matchAll(/`([^`\s]+)(?=`)/gu)]
      .map(([, named = '']) => named)
      .filter((named) => named.startsWith(starts) && !named.endsWith('.md'))
      .map((named) => named.replace(LINE_OR_ANCHOR, ''))
      .filter((named) => !isPlaceholder(named) && !exists(named))
      .map((named) => `${file}:${String(index + 1)} names ${named}`),
  );
}
