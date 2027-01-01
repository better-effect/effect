const FENCE = Object.freeze(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
const COMMENT = Object.freeze(/^ {0,3}<!--/u);
const INDENT = Object.freeze(/^(?: {4}| {0,3}\t)/u);

interface Visible {
  readonly text: string;
  readonly comment: boolean;
}

function isEscaped(line: string, at: number): boolean {
  let start = at;
  while (start > 0 && line[start - 1] === '\\') start -= 1;
  return (at - start) % 2 === 1;
}

interface Spans {
  ticks: number;
  readonly last: Map<number, number>;
  offset: number;
}
function spansOf(lines: readonly string[], from: number): Spans {
  const last = new Map<number, number>();
  let offset = 0;
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '' || FENCE.test(line) || COMMENT.test(line)) break;
    for (const m of line.matchAll(/`+/gu)) last.set(m[0].length, offset + m.index);
    offset += line.length + 1;
  }
  return { last, ticks: 0, offset: 0 };
}
function visibleLine(line: string, inside: boolean, spans: Spans): Visible {
  const parts: string[] = [];
  let comment = inside;
  const continued = spans.ticks !== 0;
  let ticks = spans.ticks;
  let copied = 0;
  for (const { 0: token, index } of line.matchAll(/<!--|-->|`+/gu)) {
    if (comment) {
      if (token === '-->') {
        copied = index + token.length;
        comment = false;
      }
    } else if (token.startsWith('`')) {
      ticks = nextSpan(line, index, token.length, spans);
      spans.ticks = ticks;
    } else if (ticks === 0 && token === '<!--' && !isEscaped(line, index)) {
      parts.push(line.slice(copied, index));
      comment = true;
    }
  }
  if (!comment) parts.push(line.slice(copied));
  spans.offset += line.length + 1;
  return { text: continued ? '' : parts.join(''), comment };
}

function nextSpan(
  line: string,
  index: number,
  width: number,
  { ticks: open, last, offset }: Spans,
): number {
  if (open !== 0) return width === open ? 0 : open;
  const size = width - Number(isEscaped(line, index));
  return (last.get(size) ?? -1) > offset + index ? size : 0;
}

function endsFence(line: string, fence: string): boolean {
  const [, mark, tail] = FENCE.exec(line) ?? [];
  return mark?.startsWith(fence) === true && tail?.trim() === '';
}

interface Block {
  fence: string | undefined;
  mayIndent: boolean;
  comment: boolean;
  spans: Spans | undefined;
}
function isCode(line: string, mark: string | undefined, block: Block): boolean {
  if (block.fence !== undefined) {
    if (endsFence(line, block.fence)) block.fence = undefined;
    return true;
  }
  if (block.comment) return false;
  if (mark === undefined) return block.mayIndent && INDENT.test(line);
  block.fence = mark;
  block.mayIndent = true;
  return true;
}

export function visibleLines(body: string): readonly string[] {
  const block: Block = { fence: undefined, mayIndent: true, comment: false, spans: undefined };
  const lines = body.split(/\r?\n/u);
  return lines.map((line, at) => {
    const mark = FENCE.exec(line)?.[1];
    const blank = line.trim() === '';
    const boundary = blank || mark !== undefined || COMMENT.test(line);
    if (boundary) block.spans = undefined;
    if (isCode(line, mark, block)) return '';
    block.spans ??= spansOf(lines, at);
    const visible = visibleLine(line, block.comment, block.spans);
    block.comment = visible.comment;
    block.mayIndent = blank;
    if (boundary) block.spans = undefined;
    return visible.text;
  });
}
export function endsInComment(line: string): boolean {
  return visibleLine(line, false, spansOf([line], 0)).comment;
}
