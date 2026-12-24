import {
  hasBlockStart,
  holdsBlock,
  linesOf,
  splitBlock,
  trimmed,
} from '@better-effect/zf-harness-contract/otel';
import type { Vars } from '@better-effect/zf-harness-contract/otel';

export const GROK_ENV: Vars = Object.freeze({
  GROK_EXTERNAL_OTEL: '1',
  OTEL_LOGS_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'otlp',
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
});

const BLOCK_NAME = 'better-effect otel grok';
export const GROK_BLOCK = `# >>> ${BLOCK_NAME} (pnpm setup-otel)
telemetry.otel_enabled = true
telemetry.otel_metrics_exporter = "otlp"
telemetry.otel_logs_exporter = "otlp"
telemetry.otel_endpoint = "http://127.0.0.1:4318"
telemetry.otel_protocol = "http/protobuf"
# <<< ${BLOCK_NAME}`;

const TELEMETRY_TABLE: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*telemetry\s*[\].]/u);
const TELEMETRY_DOTTED: Readonly<RegExp> = Object.freeze(/^\s*telemetry\s*\./u);
const TABLE_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[/u);
const OWN_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[\s*telemetry\s*\]\s*$/u);
const ROOT_KEY: Readonly<RegExp> = Object.freeze(/^[^#\s]/u);
const DOTTED_PREFIX = 'telemetry.';
const SPACES: Readonly<RegExp> = Object.freeze(/\s+/u);
const LEADING_NEWLINES: Readonly<RegExp> = Object.freeze(/^\n+/u);

function foreignKeys(inside: readonly string[]): readonly string[] {
  const own = (line: string): boolean => line.startsWith(DOTTED_PREFIX);
  const at = inside.findIndex((line) => ROOT_KEY.test(line) && !own(line));
  return at === -1 || inside.some((line) => TABLE_HEAD.test(line))
    ? []
    : inside.slice(at).filter((line) => !own(line));
}

function ownTelemetry([head = '']: readonly string[]): boolean {
  return !TABLE_HEAD.test(head) || TELEMETRY_TABLE.test(head);
}

function outsideBlock(text: string): readonly string[] {
  const { inside, outside } = splitBlock(text, BLOCK_NAME, ownTelemetry);
  return [...foreignKeys(inside), ...outside];
}

export function hasGrokBlock(text: string): boolean {
  return hasBlockStart(text, BLOCK_NAME);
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

export function grokTelemetryKept(text: string): boolean {
  return hasGrokBlock(text)
    ? holdsBlock(text, GROK_BLOCK) && !hasTelemetryTable(text)
    : ownTableHasOtel(text);
}

export function withoutGrokBlock(text: string): string {
  return trimmed(outsideBlock(text).join('\n')).replace(LEADING_NEWLINES, '');
}

export function withGrokBlock(text: string): string | undefined {
  const rest = withoutGrokBlock(text);
  if (hasTelemetryTable(rest)) return undefined;
  return rest === '' ? GROK_BLOCK : `${GROK_BLOCK}\n\n${rest}`;
}
