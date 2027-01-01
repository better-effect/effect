const FENCE = Object.freeze(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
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

function visibleLine(line: string, inside: boolean): Visible {
  const lastTick = new Map<number, number>();
  for (const match of line.matchAll(/`+/gu)) lastTick.set(match[0].length, match.index);
  const parts: string[] = [];
  let comment = inside;
  let ticks = 0;
  let copied = 0;
  for (const { 0: token, index } of line.matchAll(/<!--|-->|`+/gu)) {
    if (comment) {
      if (token === '-->') {
        copied = index + token.length;
        comment = false;
      }
    } else if (token.startsWith('`')) {
      ticks = nextSpan(line, index, token.length, ticks, lastTick);
    } else if (ticks === 0 && token === '<!--' && !isEscaped(line, index)) {
      parts.push(line.slice(copied, index));
      comment = true;
    }
  }
  if (!comment) parts.push(line.slice(copied));
  return { text: parts.join(''), comment };
}

function nextSpan(
  line: string,
  index: number,
  width: number,
  open: number,
  lastTick: ReadonlyMap<number, number>,
): number {
  if (open !== 0) return width === open ? 0 : open;
  const size = width - Number(isEscaped(line, index));
  return (lastTick.get(size) ?? -1) > index ? size : 0;
}

function endsFence(line: string, fence: string): boolean {
  const [, mark, tail] = FENCE.exec(line) ?? [];
  return mark?.startsWith(fence) === true && tail?.trim() === '';
}

export function visibleLines(body: string): readonly string[] {
  let fence: string | undefined;
  let comment = false;
  let mayIndent = true;
  return body.split(/\r?\n/u).map((line) => {
    const mark = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      if (endsFence(line, fence)) fence = undefined;
      return '';
    }
    if (!comment && mark !== undefined) {
      fence = mark;
      mayIndent = true;
      return '';
    }
    if (!comment && mayIndent && INDENT.test(line)) return '';
    const visible = visibleLine(line, comment);
    comment = visible.comment;
    mayIndent = line.trim() === '';
    return visible.text;
  });
}

export function endsInComment(line: string): boolean {
  return visibleLine(line, false).comment;
}
