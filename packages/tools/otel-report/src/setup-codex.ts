export const BLOCK_START = '# >>> better-effect otel';
export const BLOCK_END = '# <<< better-effect otel';

const TABLE_LINE: Readonly<RegExp> = Object.freeze(/^\s*\[/);
const TABLE_OPEN: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*/);
const OTEL_TABLE: Readonly<RegExp> = Object.freeze(/^otel(\s*[\].]|"?\.)/);
const OTEL_CLOSED: Readonly<RegExp> = Object.freeze(/^otel\s*\]/);
const OTEL_HEADER: Readonly<RegExp> = Object.freeze(/^\s*\[otel[\].]/);
const TRAILING_NEWLINES: Readonly<RegExp> = Object.freeze(/\n+$/);

export function linesOf(text: string): readonly string[] {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

function isOtelHeader(line: string): boolean {
  const header = line.replace(TABLE_OPEN, '');
  return OTEL_TABLE.test(header) || OTEL_CLOSED.test(header);
}

function otelSplit(text: string): {
  readonly rest: readonly string[];
  readonly otel: readonly string[];
} {
  const rest: string[] = [];
  const otel: string[] = [];
  let inBlock = false;
  let inOtel = false;
  for (const line of linesOf(text)) {
    if (line.startsWith(BLOCK_START)) inBlock = true;
    else if (line.startsWith(BLOCK_END)) inBlock = false;
    else if (!inBlock) {
      if (TABLE_LINE.test(line)) inOtel = isOtelHeader(line);
      (inOtel ? otel : rest).push(line);
    }
  }
  return { rest, otel };
}

function withoutTrailingBlanks(lines: readonly string[]): readonly string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1] === '') end -= 1;
  return lines.slice(0, end);
}

export function withoutOtel(text: string): string {
  return withoutTrailingBlanks(otelSplit(text).rest).join('\n');
}

export function otelOnly(text: string): string {
  const { otel } = otelSplit(text);
  return otel.length === 0 ? '' : `${otel.join('\n')}\n`;
}

export function hasBlock(text: string): boolean {
  return linesOf(text).some((line) => line.startsWith(BLOCK_START));
}

export function otelTableCount(text: string): number {
  return linesOf(text).filter((line) => OTEL_HEADER.test(line)).length;
}

export function sameText(left: string, right: string): boolean {
  return left.replace(TRAILING_NEWLINES, '') === right.replace(TRAILING_NEWLINES, '');
}

export function trimmed(text: string): string {
  return text.replace(TRAILING_NEWLINES, '');
}
