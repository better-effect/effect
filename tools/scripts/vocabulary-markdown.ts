import { CODE_FENCES } from './vocabulary-model.ts';

const FENCE_OPEN = /^([ \t]*)(`{3,}|~{3,})\s*([\w-]*)/u;
const FENCE_CLOSE = /^([ \t]*)(`{3,}|~{3,})\s*$/u;
const LIST_ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)\S/u;
const EMPTY_ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]*$/u;
const COMMENT_OPEN = '<!--';
export const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/u;
export const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}\s*$/u;
export const ATX_HEADING = /^ {0,3}#{1,6}(?:\s|$)/u;
export const TABLE_ROW = /^ {0,3}\|/u;
const DELIMITER_ROW = /^(?=.*\|) {0,3}\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/u;
const BLOCK_QUOTE = /^ {0,3}>/u;
const LIST_MARKER = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/u;
const COMMENT_CLOSE = '-->';
const EMPTY_COMMENT = '<!---->';
const MAX_FENCE_INDENT = 3;
export const TAB_WIDTH = 4;

export interface Block {
  readonly info: string;
  readonly fenceLine: number;
  readonly code: string;
}

type LineRole =
  | 'text'
  | 'fence-open'
  | 'fence-body'
  | 'fence-close'
  | 'comment-open'
  | 'comment-body';

interface OpenBlock {
  readonly container: number;
  readonly fence: string | undefined;
}

interface Step {
  readonly role: LineRole;
  readonly container: number;
  readonly language: string;
  readonly info: string;
  readonly open: OpenBlock | undefined;
}

interface Fence {
  readonly start: number;
  readonly stop: number;
  readonly last: number;
  readonly language: string;
  readonly info: string;
}

export function leadingColumns(line: string): number {
  return columnAfter(/^[ \t]*/u.exec(line)?.[0] ?? '');
}

function columnAfter(space: string, from = 0): number {
  return space
    .split('')
    .reduce(
      (column, char) => column + (char === '\t' ? TAB_WIDTH - (column % TAB_WIDTH) : 1),
      from,
    );
}

function listContentColumn(line: string, enclosing: number): number | undefined {
  const item = LIST_ITEM.exec(line) ?? EMPTY_ITEM.exec(line);
  if (item === null) return undefined;
  const marker = columnAfter(item[1] ?? '');
  if (marker - enclosing >= TAB_WIDTH) return undefined;
  const spacing = item[3] ?? '';
  const emptyItem = EMPTY_ITEM.test(line);
  return columnAfter(spacing, marker + (item[2]?.length ?? 0) + Number(emptyItem));
}

function interruptsParagraph(text: string): boolean {
  return (
    EMPTY_ITEM.test(text) ||
    LIST_ITEM.test(text) ||
    ATX_HEADING.test(text) ||
    THEMATIC_BREAK.test(text) ||
    FENCE_OPEN.test(text) ||
    BLOCK_QUOTE.test(text) ||
    text.startsWith(COMMENT_OPEN)
  );
}

function cellCount(row: string): number {
  const cells = row.split('|');
  if (row.trimStart().startsWith('|')) cells.shift();
  if (row.trimEnd().endsWith('|')) cells.pop();
  return cells.length;
}

function isTableHeader(lines: readonly string[], at: number, container: number): boolean {
  const header = lines[at];
  const delimiter = lines[at + 1];
  if (header === undefined || delimiter === undefined) return false;
  const item = LIST_ITEM.test(header);
  const tableContainer = item ? (listContentColumn(header, container) ?? container) : container;
  if ((!item && leadingColumns(header) < container) || leadingColumns(delimiter) < tableContainer) {
    return false;
  }
  const content = header.replace(LIST_MARKER, '').trimStart();
  const rule = delimiter.trimStart();
  return (
    content.includes('|') && DELIMITER_ROW.test(rule) && cellCount(content) === cellCount(rule)
  );
}

function isTableBodyLine(line: string | undefined, container: number): boolean {
  return (
    line !== undefined &&
    line.trim() !== '' &&
    leadingColumns(line) >= container &&
    !interruptsParagraph(line.trimStart())
  );
}

function tableContainsLine(
  lines: readonly string[],
  header: number,
  at: number,
  container: number,
): boolean {
  if (header === at) return true;
  const source = lines[header];
  const tableContainer =
    source !== undefined && LIST_ITEM.test(source)
      ? (listContentColumn(source, container) ?? container)
      : container;
  for (let row = header + 1; row <= at; row++) {
    const line = lines[row];
    if (row > header + 1 && !isTableBodyLine(line, tableContainer)) return false;
  }
  return true;
}

function inTable(lines: readonly string[], at: number, container: number): boolean {
  for (let header = at; header >= 0; header--) {
    if (
      isTableHeader(lines, header, container) &&
      tableContainsLine(lines, header, at, container)
    ) {
      return true;
    }
  }
  return false;
}

function opensEmptyItemParagraph(
  item: RegExpExecArray,
  indent: number,
  container: number,
  within: boolean,
): boolean {
  if (!within || indent < container) return false;
  return item[2] !== '-';
}

function isSpecialParagraphLine(text: string): boolean {
  return ATX_HEADING.test(text) || THEMATIC_BREAK.test(text) || text.startsWith(COMMENT_OPEN);
}

function opensSetextParagraph(indent: number, container: number, within: boolean): boolean {
  return !(within && indent >= container);
}

function opensParagraph(
  lines: readonly string[],
  at: number,
  container: number,
  within: boolean,
): boolean {
  const line = lines[at];
  if (line === undefined || line.trim() === '') return false;
  const indent = leadingColumns(line);
  if (indent - container >= TAB_WIDTH) return within;
  const emptyItem = EMPTY_ITEM.exec(line.trimStart());
  if (emptyItem !== null) return opensEmptyItemParagraph(emptyItem, indent, container, within);
  const text = line.replace(LIST_MARKER, '').trimStart();
  if (isSpecialParagraphLine(text)) return false;
  if (isTableHeader(lines, at, container) || inTable(lines, at, container)) return false;
  if (SETEXT_UNDERLINE.test(text)) return opensSetextParagraph(indent, container, within);
  return true;
}

function openLists(lists: readonly number[], line: string, paragraph: boolean): readonly number[] {
  if (line.trim() === '') return lists;
  const indent = leadingColumns(line);
  const container = lists.at(-1) ?? 0;
  const emptyItem = EMPTY_ITEM.test(line.trimStart());
  const interrupts = emptyItem ? indent < container : interruptsParagraph(line.trimStart());
  const lazy = indent - container >= TAB_WIDTH || !interrupts;
  if (paragraph && lazy) return lists;
  const outer = lists.filter((column) => column <= indent);
  const content = listContentColumn(line, outer.at(-1) ?? 0);
  return content === undefined ? outer : [...outer, content];
}

function fenceIn(pattern: RegExp, line: string, container: number): RegExpExecArray | null {
  const found = pattern.exec(line);
  const indent = columnAfter(found?.[1] ?? '');
  return found !== null && indent - container <= MAX_FENCE_INDENT ? found : null;
}

function closesFence(line: string, fence: string, container: number): boolean {
  const close = fenceIn(FENCE_CLOSE, line, container)?.[2];
  return close !== undefined && close.startsWith(fence.charAt(0)) && close.length >= fence.length;
}

export function opensComment(line: string, indent: number): boolean {
  return indent < TAB_WIDTH && line.trimStart().startsWith(COMMENT_OPEN);
}

function insideBlock(block: OpenBlock, line: string): Step {
  const { container, fence } = block;
  if (fence === undefined) {
    const open = line.includes(COMMENT_CLOSE) ? undefined : block;
    return { role: 'comment-body', container, language: '', info: '', open };
  }
  if (closesFence(line, fence, container)) {
    return { role: 'fence-close', container, language: '', info: '', open: undefined };
  }
  return { role: 'fence-body', container, language: '', info: '', open: block };
}

function outsideBlock(line: string, container: number, comments: boolean): Step {
  const fence = fenceIn(FENCE_OPEN, line, container);
  if (fence?.[2] !== undefined) {
    const open = { container, fence: fence[2] };
    const info = line.slice((fence[1]?.length ?? 0) + fence[2].length).trim();
    return { role: 'fence-open', container, language: fence[3] ?? '', info, open };
  }
  if (!comments || !opensComment(line, leadingColumns(line) - container)) {
    return { role: 'text', container, language: '', info: '', open: undefined };
  }
  const open = line.includes(COMMENT_CLOSE) ? undefined : { container, fence: undefined };
  return { role: 'comment-open', container, language: '', info: '', open };
}

function staysIn(block: OpenBlock | undefined, line: string): block is OpenBlock {
  return block !== undefined && (line.trim() === '' || leadingColumns(line) >= block.container);
}

function startsEmptyItem(line: string, paragraph: boolean, container: number): boolean {
  return EMPTY_ITEM.test(line.trimStart()) && (!paragraph || leadingColumns(line) < container);
}

export function scanLines(lines: readonly string[], comments: boolean): readonly Step[] {
  let lists: readonly number[] = [];
  let open: OpenBlock | undefined;
  let paragraph = false;
  let emptyItem = false;
  return lines.map((line, at) => {
    if (line.trim() === '' && emptyItem) lists = lists.slice(0, -1);
    const container = lists.at(-1) ?? 0;
    const openedEmptyItem = !staysIn(open, line) && startsEmptyItem(line, paragraph, container);
    if (!staysIn(open, line)) lists = openLists(lists, line, paragraph);
    const step = staysIn(open, line)
      ? insideBlock(open, line)
      : outsideBlock(line, lists.at(-1) ?? 0, comments);
    open = step.open;
    paragraph = step.role === 'text' && opensParagraph(lines, at, step.container, paragraph);
    emptyItem = openedEmptyItem;
    return step;
  });
}

function fences(lines: readonly string[]): readonly Fence[] {
  const steps = scanLines(lines, false);
  return steps.flatMap((step, start): readonly Fence[] => {
    if (step.role !== 'fence-open') return [];
    const after = steps.findIndex((next, at) => at > start && next.role !== 'fence-body');
    const stop = after < 0 ? lines.length : after;
    const last = steps[stop]?.role === 'fence-close' ? stop : stop - 1;
    return [{ start, stop, last, language: step.language, info: step.info }];
  });
}

export function fencedBlocks(text: string): readonly Block[] {
  const lines = text.split('\n');
  return fences(lines)
    .filter((fence) => CODE_FENCES.includes(fence.language))
    .map(({ start, stop, info }) => ({
      info,
      fenceLine: start + 1,
      code: lines.slice(start + 1, stop).join('\n'),
    }));
}

function withoutComments(lines: readonly string[]): readonly string[] {
  const steps = scanLines(lines, true);
  return lines.map((line, at) => {
    const role = steps[at]?.role;
    if (role === 'comment-body') return '';
    if (role !== 'comment-open') return line;
    return `${line.slice(0, line.indexOf(COMMENT_OPEN))}${EMPTY_COMMENT}`;
  });
}

export function proseLines(text: string): readonly string[] {
  const lines = withoutComments(text.split('\n'));
  const spans = fences(lines);
  return lines.map((line, at) =>
    spans.some(({ start, last }) => at >= start && at <= last) ? '' : line,
  );
}
