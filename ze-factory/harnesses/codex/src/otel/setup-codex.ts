import {
  hasBlockStart,
  holdsToml,
  isOwned,
  isTableHead,
  splitBlock,
} from '@better-effect/zf-harness-contract/otel';
import type { OwnedKeys } from '@better-effect/zf-harness-contract/otel';

export const CODEX_BLOCK_NAME = 'better-effect otel';
export const CODEX_BLOCK = `# >>> better-effect otel (pnpm setup-otel)
[otel]
environment = "better-effect"
log_user_prompt = true
exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/logs", protocol = "binary" } }
# <<< better-effect otel`;

export const OTEL_OWNED: OwnedKeys = Object.freeze([
  Object.freeze({ path: Object.freeze(['otel']) }),
]);

function otelSplit(text: string): {
  readonly rest: readonly string[];
  readonly otel: readonly string[];
} {
  const rest: string[] = [];
  const otel: string[] = [];
  let inOtel = false;
  for (const line of splitBlock(text, CODEX_BLOCK_NAME, (table) => isOwned(table, OTEL_OWNED))
    .outside) {
    if (isTableHead(line)) inOtel = isOwned([line], OTEL_OWNED);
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
  return hasBlockStart(text, CODEX_BLOCK_NAME);
}

export function codexTelemetryKept(text: string): boolean {
  return holdsToml(text, CODEX_BLOCK);
}
