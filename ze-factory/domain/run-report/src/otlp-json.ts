import type { SpanValue } from '@better-effect/zf-model';
import type { SpanRecord } from './otlp-trace.ts';

export const SERVICE_NAME = 'zf-director';
export const SPANS_PER_BATCH = 500;
const SCOPE_NAME = 'zf-run-report';
const KIND_INTERNAL = 1;
const STATUS_ERROR = 2;
const NANOS_IN_MILLI = '000000';

interface WireAttribute {
  readonly key: string;
  readonly value:
    | { readonly stringValue: string }
    | { readonly boolValue: boolean }
    | { readonly intValue: string }
    | { readonly doubleValue: number };
}

function wireAttribute(key: string, value: SpanValue): WireAttribute {
  if (typeof value === 'string') return { key, value: { stringValue: value } };
  if (typeof value === 'boolean') return { key, value: { boolValue: value } };
  return Number.isSafeInteger(value)
    ? { key, value: { intValue: String(value) } }
    : { key, value: { doubleValue: value } };
}

function wireSpan(span: SpanRecord): Readonly<Record<string, unknown>> {
  return {
    traceId: span.traceID,
    spanId: span.spanID,
    ...(span.parentID === undefined ? {} : { parentSpanId: span.parentID }),
    name: span.name,
    kind: KIND_INTERNAL,
    startTimeUnixNano: `${String(span.from)}${NANOS_IN_MILLI}`,
    endTimeUnixNano: `${String(span.to)}${NANOS_IN_MILLI}`,
    attributes: Object.entries(span.attributes).map(([key, value]) => wireAttribute(key, value)),
    status: span.failed ? { code: STATUS_ERROR } : {},
  };
}

function requestOf(spans: readonly SpanRecord[]): string {
  return JSON.stringify({
    resourceSpans: [
      {
        resource: { attributes: [wireAttribute('service.name', SERVICE_NAME)] },
        scopeSpans: [{ scope: { name: SCOPE_NAME }, spans: spans.map(wireSpan) }],
      },
    ],
  });
}

export function otlpRequests(
  spans: readonly SpanRecord[],
  size: number = SPANS_PER_BATCH,
): readonly string[] {
  const step = Math.max(1, Math.floor(size));
  const count = Math.ceil(spans.length / step);
  return Array.from({ length: count }, (_unused, index) =>
    requestOf(spans.slice(index * step, (index + 1) * step)),
  );
}
