import { linesOf, trimmed } from '@better-effect/zf-harness-contract/otel';
import type { Vars } from '@better-effect/zf-harness-contract/otel';

export const GROK_ENV: Vars = Object.freeze({
  GROK_EXTERNAL_OTEL: '1',
  OTEL_LOGS_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'otlp',
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
});

const GROK_BLOCK_START = '# >>> better-effect otel grok';
const GROK_BLOCK_END = '# <<< better-effect otel grok';
const GROK_BLOCK = `${GROK_BLOCK_START} (tools/scripts/setup-otel.sh)
telemetry.otel_enabled = true
telemetry.otel_metrics_exporter = "otlp"
telemetry.otel_logs_exporter = "otlp"
telemetry.otel_endpoint = "http://127.0.0.1:4318"
telemetry.otel_protocol = "http/protobuf"
${GROK_BLOCK_END}`;

const TELEMETRY_TABLE: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*telemetry\s*[\].]/u);
const TELEMETRY_DOTTED: Readonly<RegExp> = Object.freeze(/^\s*telemetry\s*\./u);
const TABLE_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[/u);
const OWN_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[\s*telemetry\s*\]\s*$/u);
const DOTTED_PREFIX = 'telemetry.';
const SPACES: Readonly<RegExp> = Object.freeze(/\s+/u);
const LEADING_NEWLINES: Readonly<RegExp> = Object.freeze(/^\n+/u);

function outsideBlock(text: string): readonly string[] {
  const kept: string[] = [];
  let inBlock = false;
  for (const line of linesOf(text)) {
    if (line.startsWith(GROK_BLOCK_START)) inBlock = true;
    else if (line.startsWith(GROK_BLOCK_END)) inBlock = false;
    else if (!inBlock) kept.push(line);
  }
  return kept;
}

export function hasGrokBlock(text: string): boolean {
  return linesOf(text).some((line) => line.startsWith(GROK_BLOCK_START));
}

export function hasTelemetryTable(text: string): boolean {
  return outsideBlock(text).some(
    (line) => TELEMETRY_TABLE.test(line) || TELEMETRY_DOTTED.test(line),
  );
}

function compact(line: string): string {
  return line.split(SPACES).join('');
}

function wantedKeys(): readonly string[] {
  return linesOf(GROK_BLOCK)
    .filter((line) => line.startsWith(DOTTED_PREFIX))
    .map((line) => compact(line.slice(DOTTED_PREFIX.length)));
}

function ownTableLines(text: string): readonly string[] {
  const kept: string[] = [];
  let inTable = false;
  for (const line of outsideBlock(text)) {
    if (OWN_HEAD.test(line)) inTable = true;
    else if (TABLE_HEAD.test(line)) inTable = false;
    else if (inTable) kept.push(compact(line));
  }
  return kept;
}

export function ownTableHasOtel(text: string): boolean {
  const own = ownTableLines(text);
  return wantedKeys().every((wanted) => own.includes(wanted));
}

export function withoutGrokBlock(text: string): string {
  return trimmed(outsideBlock(text).join('\n')).replace(LEADING_NEWLINES, '');
}

export function withGrokBlock(text: string): string | undefined {
  const rest = withoutGrokBlock(text);
  if (hasTelemetryTable(rest)) return undefined;
  return rest === '' ? GROK_BLOCK : `${GROK_BLOCK}\n\n${rest}`;
}
