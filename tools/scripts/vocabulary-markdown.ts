import { CODE_FENCES } from './vocabulary-model.ts';

const FENCE_OPEN = /^([ \t]*)(`{3,}|~{3,})\s*([\w-]*)/u;
const FENCE_CLOSE = /^([ \t]*)(`{3,}|~{3,})\s*$/u;
const LIST_ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)\S/u;
const COMMENT_OPEN = '<!--';
export const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/u;
export const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}\s*$/u;
export const ATX_HEADING = /^ {0,3}#{1,6}(?:\s|$)/u;
export const TABLE_ROW = /^ {0,3}\|/u;
const BLOCK_QUOTE = /^ {0,3}>/u;
const LIST_MARKER = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/u;
const COMMENT_CLOSE = '-->';
const EMPTY_COMMENT = '<!---->';
const MAX_FENCE_INDENT = 3;
export const TAB_WIDTH = 4;

export interface Block {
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
  readonly open: OpenBlock | undefined;
}

interface Fence {
  readonly start: number;
  readonly stop: number;
  readonly last: number;
  readonly language: string;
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
  const item = LIST_ITEM.exec(line);
  if (item === null) return undefined;
  const marker = columnAfter(item[1] ?? '');
  if (marker - enclosing >= TAB_WIDTH) return undefined;
  return columnAfter(item[3] ?? '', marker + (item[2]?.length ?? 0));
}

function interruptsParagraph(text: string): boolean {
  return (
    LIST_ITEM.test(text) ||
    ATX_HEADING.test(text) ||
    THEMATIC_BREAK.test(text) ||
    FENCE_OPEN.test(text) ||
    BLOCK_QUOTE.test(text) ||
    text.startsWith(COMMENT_OPEN)
  );
}

function opensParagraph(line: string, container: number, within: boolean): boolean {
  if (line.trim() === '') return false;
  const indent = leadingColumns(line);
  if (indent - container >= TAB_WIDTH) return within;
  const text = line.replace(LIST_MARKER, '').trimStart();
  if (ATX_HEADING.test(text) || THEMATIC_BREAK.test(text) || TABLE_ROW.test(text)) return false;
  if (text.startsWith(COMMENT_OPEN)) return false;
  if (SETEXT_UNDERLINE.test(text)) return !(within && indent >= container);
  return true;
}

function openLists(lists: readonly number[], line: string, paragraph: boolean): readonly number[] {
  if (line.trim() === '') return lists;
  const lazy =
    leadingColumns(line) - (lists.at(-1) ?? 0) >= TAB_WIDTH ||
    !interruptsParagraph(line.trimStart());
  if (paragraph && lazy) return lists;
  const indent = leadingColumns(line);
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
    return { role: 'comment-body', container, language: '', open };
  }
  if (closesFence(line, fence, container)) {
    return { role: 'fence-close', container, language: '', open: undefined };
  }
  return { role: 'fence-body', container, language: '', open: block };
}

function outsideBlock(line: string, container: number, comments: boolean): Step {
  const fence = fenceIn(FENCE_OPEN, line, container);
  if (fence?.[2] !== undefined) {
    const open = { container, fence: fence[2] };
    return { role: 'fence-open', container, language: fence[3] ?? '', open };
  }
  if (!comments || !opensComment(line, leadingColumns(line) - container)) {
    return { role: 'text', container, language: '', open: undefined };
  }
  const open = line.includes(COMMENT_CLOSE) ? undefined : { container, fence: undefined };
  return { role: 'comment-open', container, language: '', open };
}

function staysIn(block: OpenBlock | undefined, line: string): block is OpenBlock {
  return block !== undefined && (line.trim() === '' || leadingColumns(line) >= block.container);
}

export function scanLines(lines: readonly string[], comments: boolean): readonly Step[] {
  let lists: readonly number[] = [];
  let open: OpenBlock | undefined;
  let paragraph = false;
  return lines.map((line) => {
    if (!staysIn(open, line)) lists = openLists(lists, line, paragraph);
    const step = staysIn(open, line)
      ? insideBlock(open, line)
      : outsideBlock(line, lists.at(-1) ?? 0, comments);
    open = step.open;
    paragraph = step.role === 'text' && opensParagraph(line, step.container, paragraph);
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
    return [{ start, stop, last, language: step.language }];
  });
}

export function fencedBlocks(text: string): readonly Block[] {
  const lines = text.split('\n');
  return fences(lines)
    .filter((fence) => CODE_FENCES.includes(fence.language))
    .map(({ start, stop }) => ({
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
