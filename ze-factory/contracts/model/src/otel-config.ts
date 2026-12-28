import { settleSync } from '@better-effect/kernel';

export interface OtelConfig {
  readonly enabled: boolean;
  readonly endpoint: string;
  readonly serviceName: string;
  readonly sample: number;
  readonly minSpanMs: number;
  readonly maxSpansPerSecond: number;
  readonly removeFilesAfterDays?: number;
}
export interface GaugesConfig {
  readonly everySeconds: number;
}

export const DEFAULT_OTEL: OtelConfig = Object.freeze({
  enabled: false,
  endpoint: 'http://127.0.0.1:4318',
  serviceName: 'zf-director',
  sample: 1,
  minSpanMs: 20,
  maxSpansPerSecond: 500,
});
export const DEFAULT_GAUGES: GaugesConfig = Object.freeze({ everySeconds: 15 });

const TRACES_PATH = '/v1/traces';
const LOOPBACK: readonly string[] = Object.freeze(['127.0.0.1', '[::1]']);

export function tracesURLOf(endpoint: string): string | undefined {
  const parsed = settleSync(() => new URL(endpoint));
  if (parsed.kind !== 'ok') return undefined;
  const { protocol, hostname, username, password, origin } = parsed.value;
  const local = protocol === 'http:' && LOOPBACK.includes(hostname);
  return local && username === '' && password === '' ? `${origin}${TRACES_PATH}` : undefined;
}
