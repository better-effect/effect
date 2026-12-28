import {
  hasBlockStart,
  holdsToml,
  isOwned,
  isTableHead,
  parseToml,
  splitBlock,
  trimmed,
} from '@better-effect/zf-harness-contract/otel';
import type { OwnedKeys, Vars } from '@better-effect/zf-harness-contract/otel';

export const GROK_ENV: Vars = Object.freeze({
  GROK_EXTERNAL_OTEL: '1',
  OTEL_LOGS_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'otlp',
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
});

export const GROK_BLOCK_NAME = 'better-effect otel grok';
export const GROK_BLOCK = `# >>> ${GROK_BLOCK_NAME} (pnpm setup-otel)
telemetry.otel_enabled = true
telemetry.otel_metrics_exporter = "otlp"
telemetry.otel_logs_exporter = "otlp"
telemetry.otel_endpoint = "http://127.0.0.1:4318"
telemetry.otel_protocol = "http/protobuf"
# <<< ${GROK_BLOCK_NAME}`;

export const TELEMETRY_OWNED: OwnedKeys = Object.freeze(
  ['enabled', 'metrics_exporter', 'logs_exporter', 'endpoint', 'protocol'].map((name) => ({
    path: ['telemetry', `otel_${name}`],
  })),
);
const LEADING_NEWLINES: Readonly<RegExp> = Object.freeze(/^\n+/u);

function outsideBlock(text: string): readonly string[] {
  const rootKeys = ([head = '']: readonly string[]): boolean => !isTableHead(head);
  const { inside, outside } = splitBlock(text, GROK_BLOCK_NAME, rootKeys);
  return [...inside.filter((line) => !isOwned([line], TELEMETRY_OWNED)), ...outside];
}

export function hasGrokBlock(text: string): boolean {
  return hasBlockStart(text, GROK_BLOCK_NAME);
}

export function hasTelemetryTable(text: string): boolean {
  const parsed = parseToml(withoutGrokBlock(text));
  return parsed.kind === 'ok' && parsed.value['telemetry'] !== undefined;
}

export function grokTelemetryKept(text: string): boolean {
  return holdsToml(text, GROK_BLOCK);
}

export function withoutGrokBlock(text: string): string {
  return trimmed(outsideBlock(text).join('\n')).replace(LEADING_NEWLINES, '');
}

export function withGrokBlock(text: string): string | undefined {
  const rest = withoutGrokBlock(text);
  if (hasTelemetryTable(rest)) return undefined;
  return rest === '' ? GROK_BLOCK : `${GROK_BLOCK}\n\n${rest}`;
}
