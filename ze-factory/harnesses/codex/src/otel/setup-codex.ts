import {
  definitionsOf,
  hasBlockStart,
  isTableHead,
  isUnder,
  linesOf,
  splitBlock,
} from '@better-effect/zf-harness-contract/otel';

const BLOCK_NAME = 'better-effect otel';
export const CODEX_BLOCK = `# >>> better-effect otel (pnpm setup-otel)
[otel]
environment = "better-effect"
log_user_prompt = true
exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/logs", protocol = "binary" } }
# <<< better-effect otel`;

const TABLE_OPEN: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*/);
const OTEL_TABLE: Readonly<RegExp> = Object.freeze(/^otel(\s*[\].]|"?\.)/);
const OTEL_CLOSED: Readonly<RegExp> = Object.freeze(/^otel\s*\]/);
const OTEL_HEADER: Readonly<RegExp> = Object.freeze(/^\s*\[otel[\].]/);

function isOtelHeader(line: string): boolean {
  const header = line.replace(TABLE_OPEN, '');
  return OTEL_TABLE.test(header) || OTEL_CLOSED.test(header);
}

function ownOtel([head = '']: readonly string[]): boolean {
  return !isTableHead(head) || isOtelHeader(head);
}

export function hasOtelKey(text: string): boolean {
  return definitionsOf(text).some((found) => found.scope === '' && isUnder(found.path, 'otel'));
}

function otelSplit(text: string): {
  readonly rest: readonly string[];
  readonly otel: readonly string[];
} {
  const rest: string[] = [];
  const otel: string[] = [];
  let inOtel = false;
  for (const line of splitBlock(text, BLOCK_NAME, ownOtel).outside) {
    if (isTableHead(line)) inOtel = isOtelHeader(line);
    (inOtel ? otel : rest).push(line);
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
  return hasBlockStart(text, BLOCK_NAME);
}

export function otelTableCount(text: string): number {
  return linesOf(text).filter((line) => OTEL_HEADER.test(line)).length;
}
