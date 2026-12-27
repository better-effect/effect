import { ROOT_CONTEXT, SpanKind, SpanStatusCode, TraceFlags, trace } from '@opentelemetry/api';
import type { Context, HrTime, SpanContext } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import type { IdGenerator, SpanExporter } from '@opentelemetry/sdk-trace';
import type { SpanBudget } from './span-budget.ts';
import { QUEUE_MAX } from './span-budget.ts';
import type { SpanRef, SpanSeed, SpanSink } from './span-sink.ts';

export const EXPORT_LIMIT_MS = 2000;
const SENT: readonly number[] = Object.freeze([0]);
const BATCH = 512;
const DELAY_MS = 5000;
const SECOND_MS = 1000;
const NANOS = 1_000_000;

export interface OtelSinkInput {
  readonly url: string;
  readonly serviceName: string;
  readonly budget: SpanBudget;
  readonly exporter?: SpanExporter;
  readonly delayMs?: number;
}

function counted(inner: SpanExporter, budget: SpanBudget): SpanExporter {
  return {
    export: (spans, told) => {
      inner.export(spans, (result) => {
        budget.done(spans.length, SENT.includes(result.code));
        told(result);
      });
    },
    shutdown: async () => inner.shutdown(),
    ...(inner.forceFlush === undefined ? {} : { forceFlush: inner.forceFlush.bind(inner) }),
  };
}

function contextOf({ traceID, spanID }: SpanRef): SpanContext {
  return { traceId: traceID, spanId: spanID, traceFlags: TraceFlags.SAMPLED };
}

function hrTimeOf(epochMs: number): HrTime {
  const seconds = Math.floor(epochMs / SECOND_MS);
  return [seconds, Math.round((epochMs - seconds * SECOND_MS) * NANOS)];
}

function parentOf(seed: SpanSeed): Context {
  const { traceID, parentID } = seed;
  return parentID === undefined
    ? ROOT_CONTEXT
    : trace.setSpanContext(ROOT_CONTEXT, contextOf({ traceID, spanID: parentID }));
}

export function otelSink(input: OtelSinkInput): SpanSink {
  const { url, serviceName, budget, delayMs = DELAY_MS } = input;
  const next = { traceID: '', spanID: '' };
  const idGenerator: IdGenerator = {
    generateTraceId: () => next.traceID,
    generateSpanId: () => next.spanID,
  };
  const exporter = input.exporter ?? new OTLPTraceExporter({ url, timeoutMillis: EXPORT_LIMIT_MS });
  const provider = new TracerProvider({
    sampler: new AlwaysOnSampler(),
    resource: resourceFromAttributes({ 'service.name': serviceName }),
    idGenerator,
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: counted(exporter, budget),
        maxQueueSize: QUEUE_MAX,
        maxExportBatchSize: BATCH,
        scheduledDelayMillis: delayMs,
        exportTimeoutMillis: EXPORT_LIMIT_MS + EXPORT_LIMIT_MS,
      }),
    ],
  });
  const tracer = provider.getTracer(serviceName);
  return {
    add: (seed) => {
      if (!budget.take()) return;
      next.traceID = seed.traceID;
      next.spanID = seed.spanID;
      const span = tracer.startSpan(
        seed.name,
        {
          kind: SpanKind.INTERNAL,
          startTime: hrTimeOf(seed.from),
          attributes: seed.attributes,
          ...(seed.link === undefined ? {} : { links: [{ context: contextOf(seed.link) }] }),
        },
        parentOf(seed),
      );
      if (seed.failed) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end(hrTimeOf(seed.to));
    },
    close: async () => provider.shutdown(),
  };
}
