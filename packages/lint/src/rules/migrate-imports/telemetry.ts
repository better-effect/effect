import type { SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isHostNode, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import type { Finding } from './support.ts';

export const TELEMETRY_REPLACEMENTS: ReadonlyMap<string, string> = new Map([
  [
    'OtelLogger',
    "`logs.getLogger('billing').emit({ severityNumber: SeverityNumber.WARN, body: 'slow query' })` (`logs`, `SeverityNumber` from `@opentelemetry/api-logs`)",
  ],
  [
    'OtelMetrics',
    "`metrics.getMeter('billing').createCounter('invoices.sent').add(1)` (`metrics` from `@opentelemetry/api`)",
  ],
  [
    'OtelTracer',
    "`trace.getTracer('billing')` for hand-written spans; in op code `traced('charge', op)` from `@better-effect/opentelemetry`",
  ],
  [
    'Resource',
    "`resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0' })` (`@opentelemetry/resources`, `@opentelemetry/semantic-conventions`)",
  ],
  [
    'Otlp',
    '`new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`',
  ],
  ['OtlpExporter', '`new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }))`'],
  [
    'OtlpLogger',
    "`new BatchLogRecordProcessor(new OTLPLogExporter({ url }))`; emit with `logs.getLogger('billing').emit({ severityNumber, body })`",
  ],
  [
    'OtlpMetrics',
    '`new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url }), exportIntervalMillis: 10_000 })`',
  ],
  [
    'OtlpResource',
    "`resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2' })`",
  ],
  ['OtlpSerialization', '`@opentelemetry/exporter-trace-otlp-http` (JSON OTLP over HTTP)'],
  [
    'OtlpTracer',
    "`new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))], sampler })`; spans come from `traced('charge', op)`",
  ],
  [
    'PrometheusMetrics',
    '`new PrometheusExporter({ port: 9464 })` from `@opentelemetry/exporter-prometheus`, in `metricReaders`',
  ],
  [
    'OtlpProxy',
    "`app.post('/otlp/v1/:signal', (c) => proxy(collector + '/v1/' + c.req.param('signal'), { raw: c.req.raw, headers }))` with `hono/proxy`",
  ],
  [
    'NodeSdk',
    'standard → `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`, shut down with `await sdk.shutdown()` (C24)',
  ],
  [
    'WebSdk',
    'standard → `new TracerProvider({ resource, spanProcessors })` from `@opentelemetry/sdk-trace`, registered with `trace.setGlobalTracerProvider(provider)`; `MeterProvider` and `LoggerProvider` for the other signals',
  ],
]);

export function isTelemetrySource(source: string): boolean {
  return (
    source === '@effect/opentelemetry' ||
    source.startsWith('@effect/opentelemetry/') ||
    source === 'effect/unstable/observability' ||
    source.startsWith('effect/unstable/observability/')
  );
}

function telemetryKey(module: string, member?: string): string | undefined {
  if (module === 'opentelemetry' || module === 'unstable/observability') return member;
  if (module.startsWith('opentelemetry/') || module.startsWith('unstable/observability/')) {
    return module.slice(module.lastIndexOf('/') + 1);
  }
  return undefined;
}

export function telemetryReplacement(module: string, member?: string): string | undefined {
  const key = telemetryKey(module, member);
  return key === undefined ? undefined : TELEMETRY_REPLACEMENTS.get(key);
}

function specifierReferences(
  sourceCode: SourceCode,
  specifier: NodeRecord,
  into: { readonly identifier: NodeRecord }[],
): void {
  for (const variable of declaredVariablesAt(sourceCode, specifier)) {
    for (const reference of variable.references) {
      if (isHostNode(reference.identifier))
        into.push({ identifier: asRecord(reference.identifier) });
    }
  }
}

export function telemetryReferences(
  sourceCode: SourceCode,
  statement: NodeRecord,
  into: { readonly identifier: NodeRecord }[],
): void {
  for (const specifier of nodesOf(statement['specifiers'])) {
    specifierReferences(sourceCode, specifier, into);
  }
}

export function telemetryModuleFindings(
  identifier: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): readonly Finding[] {
  const binding = bindings.get(String(identifier['name']));
  if (binding === undefined || binding.shape === 'named') return [];
  if (!isTelemetrySource(binding.source)) return [];
  const { module } = binding;
  const replacement = telemetryReplacement(module);
  return [
    {
      node: asNode(identifier),
      position: rangeOf(identifier)[0],
      messageId: replacement === undefined ? 'fallbackMember' : 'fallbackTelemetry',
      data: { api: module, anchor: 'not-yet-covered', module, replacement: replacement ?? '' },
    },
  ];
}
