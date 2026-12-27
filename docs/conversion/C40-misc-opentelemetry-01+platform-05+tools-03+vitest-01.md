# Conversion bundle C40-misc-opentelemetry-01+platform-05+tools-03+vitest-01 (Conversion batch C40 (opentelemetry, platform/node pt 5, tools/utils, vitest) (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/opentelemetry/NodeSdk.md -->

# packages/opentelemetry/NodeSdk → better-effect

Upstream purpose: Node set-up in one place: takes span processors, metric readers, log-record processors and a service name and version, builds the SDK pieces, registers them with upstream's tracer, metrics and logger, and flushes and shuts everything down with a time limit when the scope closes. Also a variant that gives an empty resource and nothing else.

Module disposition: standard → `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`, shut down with `await sdk.shutdown()` (C24)

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Configuration` | interface | `standard` | `NodeSDKConfiguration` from `@opentelemetry/sdk-node`; renames: `spanProcessor` → `spanProcessors`, `metricReader` → `metricReaders`, `logRecordProcessor` → `logRecordProcessors`, `resource: { serviceName, … }` → `resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing' })` | Upstream's config object accepts one or many processors and a name/version/attributes triple; the SDK's takes arrays and a resource. Use `spanProcessors` and `resource`, not `traceExporter` / `serviceName` (C24) |
| `layerTracerProvider` | const | `standard` | `const provider = new TracerProvider({ resource, spanProcessors: [new BatchSpanProcessor(exporter)] }); trace.setGlobalTracerProvider(provider)`; at exit `await provider.forceFlush(); await provider.shutdown()` | Builds a tracer provider tied to the resource and flushes, then shuts it down, with a time cap. `NodeSDK` does the same for you; hand-building is only for tests. Who calls shutdown is Q-C24-01 |
| `layer` | const | `standard` | `const sdk = new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }); sdk.start(); process.once('SIGTERM', () => void sdk.shutdown())` | One call wires traces, metrics and logs and registers cleanup. Cleanup is an explicit `await sdk.shutdown()` at the end of `main` (or `runMain`'s exit hook); the old `shutdownTimeout` is `await Promise.race([sdk.shutdown(), new Promise((r) => setTimeout(r, 3_000))])`. Who flushes at exit: Q-C24-01. `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are read by the SDK's default detectors |
| `layerEmpty` | const | `standard` | `emptyResource()` from `@opentelemetry/resources`, or simply start nothing: with no SDK registered the API is a no-op | An empty resource for tests that want the services present but no export. Without `sdk.start()` every `trace` / `metrics` call is a cheap no-op, which is what tests want |

## You already have this

**An open standard does this (`standard`)** (4)

- `NodeSdk.Configuration` → `NodeSDKConfiguration` from `@opentelemetry/sdk-node`; renames: `spanProcessor` → `spanProcessors`, `metricReader` → `metricReaders`, `logRecordProcessor` → `logRecordProcessors`, `resource: { serviceName, … }` → `resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing' })`
- `NodeSdk.layerTracerProvider` → `const provider = new TracerProvider({ resource, spanProcessors: [new BatchSpanProcessor(exporter)] }); trace.setGlobalTracerProvider(provider)`; at exit `await provider.forceFlush(); await provider.shutdown()`
- `NodeSdk.layer` → `const sdk = new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }); sdk.start(); process.once('SIGTERM', () => void sdk.shutdown())`
- `NodeSdk.layerEmpty` → `emptyResource()` from `@opentelemetry/resources`, or simply start nothing: with no SDK registered the API is a no-op

## Use these instead

`NodeSdk`: a configuration object that describes another configuration object. `NodeSDK` takes the same arguments and skips the middle manager.

- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (Apache-2.0): one-call SDK setup for Node (`new NodeSDK({ … }).start()`). Fits because: composition-root code only; `resource`, `spanProcessors`, `metricReaders`, `logRecordProcessors` (C24).
- [`@opentelemetry/sdk-trace`](https://www.npmjs.com/package/@opentelemetry/sdk-trace) (Apache-2.0): Node tracer provider (`NodeTracerProvider`). Fits because: use it when you want a provider without the whole `NodeSDK`.

## Notes and gaps

- Snippets assume the SDK 2.x / 0.30x line verified with `npm view` on 29 Nov 2026 (`@opentelemetry/sdk-node` 0.301.2).
- Exit-time flushing and per-invocation flushing on serverless are open as Q-C24-01; this module adds no new question.

---
<!-- file: api/packages/opentelemetry/OtelLogger.md -->

# packages/opentelemetry/OtelLogger → better-effect

Upstream purpose: Turns upstream's log events into OpenTelemetry log records: severity mapped from the log level, message as body, annotations and timing spans as attributes, error details as exception attributes, trace and span ids of the current span, and optional merging with the loggers already installed. Includes a provider service and a layer that builds the provider from processors.

Module disposition: standard → OpenTelemetry Logs: `logs.getLogger('billing').emit({ severityNumber, severityText, body, attributes })` from `@opentelemetry/api-logs`; processors configured via `NodeSDK`'s `logRecordProcessors`

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OtelLoggerProvider` | class | `standard` | `const provider = logs.getLoggerProvider()` (global), or `new LoggerProvider({ resource, processors })` from `@opentelemetry/sdk-logs` | A service tag around a provider object. The API keeps the global one |
| `logLevelToSeverityNumber` | const | `standard` | `const severity = { trace: SeverityNumber.TRACE, debug: SeverityNumber.DEBUG, info: SeverityNumber.INFO, warn: SeverityNumber.WARN, error: SeverityNumber.ERROR, fatal: SeverityNumber.FATAL } as const` | A six-way switch; a lookup object does the same. Log levels are plain strings in better-effect |
| `make` | const | `standard` | `const log = logs.getLogger('billing'); log.emit({ severityNumber: SeverityNumber.ERROR, severityText: 'ERROR', body: 'charge failed', attributes: { 'order.id': id } })` | Builds a logger object for upstream's logging system. Records emitted inside an active span carry its trace and span ids automatically. Whether there is an ambient logger or only a `log` port in deps is Q-C09-06 |
| `layer` | const | `standard` | a logger port in deps backed by the logs API: `const log = { warn: (body: string, attributes?: Attributes) => otel.emit({ severityNumber: SeverityNumber.WARN, body, attributes }) }`; with pino: `pino-opentelemetry-transport` | Installs the OTel logger next to or instead of the existing ones (`mergeWithExisting`). With a port there is no registry to merge into: you pass the one you want. Q-C09-06 |
| `layerLoggerProvider` | const | `standard` | `const provider = new LoggerProvider({ resource, processors: [new BatchLogRecordProcessor(new OTLPLogExporter())] }); logs.setGlobalLoggerProvider(provider)`; or `NodeSDK({ logRecordProcessors })` | Builds the provider and shuts it down with a time cap; shutdown is `await provider.shutdown()` or the SDK's own. Q-C24-01 |

## You already have this

**An open standard does this (`standard`)** (5)

- `OtelLogger.OtelLoggerProvider` → `const provider = logs.getLoggerProvider()` (global), or `new LoggerProvider({ resource, processors })` from `@opentelemetry/sdk-logs`
- `OtelLogger.logLevelToSeverityNumber` → `const severity = { trace: SeverityNumber.TRACE, debug: SeverityNumber.DEBUG, info: SeverityNumber.INFO, warn: SeverityNumber.WARN, error: SeverityNumber.ERROR, fatal: SeverityNumber.FATAL } as const`
- `OtelLogger.make` → `const log = logs.getLogger('billing'); log.emit({ severityNumber: SeverityNumber.ERROR, severityText: 'ERROR', body: 'charge failed', attributes: { 'order.id': id } })`
- `OtelLogger.layer` → a logger port in deps backed by the logs API: `const log = { warn: (body: string, attributes?: Attributes) => otel.emit({ severityNumber: SeverityNumber.WARN, body, attributes }) }`; with pino: `pino-opentelemetry-transport`
- `OtelLogger.layerLoggerProvider` → `const provider = new LoggerProvider({ resource, processors: [new BatchLogRecordProcessor(new OTLPLogExporter())] }); logs.setGlobalLoggerProvider(provider)`; or `NodeSDK({ logRecordProcessors })`

## Use these instead

`OtelLogger`: a logger whose job is to hand your logs to another logger. The logs API has an `emit` method and no sense of occasion.

- [`@opentelemetry/api-logs`](https://www.npmjs.com/package/@opentelemetry/api-logs) (Apache-2.0): logs API: `logs.getLogger(name).emit(…)`, `SeverityNumber`. Fits because: log records pick up the active span's trace and span ids.
- [`@opentelemetry/sdk-logs`](https://www.npmjs.com/package/@opentelemetry/sdk-logs) (Apache-2.0): `LoggerProvider`, `BatchLogRecordProcessor`. Fits because: processors go straight into `logRecordProcessors`.
- [`pino-opentelemetry-transport`](https://www.npmjs.com/package/pino-opentelemetry-transport) (MIT): ships `pino` logs as OTLP log records. Fits because: if you log with pino instead of calling the logs API; plain objects.

## Notes and gaps

- Upstream attaches fiber ids and log-span durations as attributes; better-effect has neither fibers nor log spans, so those attributes simply do not exist (DL-01).
- Exception attributes: pass `'exception.type'`, `'exception.message'` and `'exception.stacktrace'` in `attributes` yourself, or use `span.recordException(err)` on the active span.
- Ambient logger vs port in deps: Q-C09-06 (existing).

---
<!-- file: api/packages/opentelemetry/OtelMetrics.md -->

# packages/opentelemetry/OtelMetrics → better-effect

Upstream purpose: Lets OpenTelemetry metric readers see upstream's private metric registry: a producer that converts the registry's counters, gauges and histograms into OpenTelemetry data (cumulative or delta), a function that binds a producer to readers and shuts them down with a time cap, and a layer that does both.

Module disposition: standard → instruments created with `metrics.getMeter(name)` from `@opentelemetry/api`, read by `new PeriodicExportingMetricReader({ exporter })` in `NodeSDK`'s `metricReaders` (C10 `Metric`)

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TemporalityPreference` | type | `standard` | `new OTLPMetricExporter({ temporalityPreference: AggregationTemporalityPreference.DELTA })` (both from `@opentelemetry/exporter-metrics-otlp-http`); or env `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE=delta` | A two-value choice that upstream implemented by remembering the previous snapshot. The exporter does the arithmetic |
| `makeProducer` | const | `not-needed` | Nothing to build: `const queueDepth = meter.createObservableGauge('queue.depth'); queueDepth.addCallback((r) => r.observe(queue.size))` | A producer converts a foreign registry into OpenTelemetry data. There is no foreign registry. For data that really lives elsewhere, observable instruments pull it on collection |
| `registerProducer` | const | `not-needed` | `const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 15_000 })`, passed as `metricReaders: [reader]`; stopped by `await sdk.shutdown()` | Binding readers to a producer and stopping them with a deadline. The SDK binds its own readers and stops them on shutdown |
| `layer` | const | `standard` | `new NodeSDK({ resource, metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })] }).start()` | One option in the composition root instead of a layer that needs a resource, a producer and a scope. Prometheus pull instead of push is `@opentelemetry/exporter-prometheus` (C24) |

## You already have this

**An open standard does this (`standard`)** (2)

- `OtelMetrics.TemporalityPreference` → `new OTLPMetricExporter({ temporalityPreference: AggregationTemporalityPreference.DELTA })` (both from `@opentelemetry/exporter-metrics-otlp-http`); or env `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE=delta`
- `OtelMetrics.layer` → `new NodeSDK({ resource, metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })] }).start()`

**The concept disappears; write this instead (`not-needed`)** (2)

- `OtelMetrics.makeProducer` → Nothing to build: `const queueDepth = meter.createObservableGauge('queue.depth'); queueDepth.addCallback((r) => r.observe(queue.size))`
- `OtelMetrics.registerProducer` → `const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 15_000 })`, passed as `metricReaders: [reader]`; stopped by `await sdk.shutdown()`

## Use these instead

`OtelMetrics`: a producer for a registry that exists only so a producer can read it. `meter.createCounter` has no such ambitions.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the OpenTelemetry API: tracer, meter, context, propagation. Fits because: op code and `withSpan` call it directly; vendor-neutral, no wrapper (CC-07, ST-16).
- [`@opentelemetry/sdk-metrics`](https://www.npmjs.com/package/@opentelemetry/sdk-metrics) (Apache-2.0): `MeterProvider`, `PeriodicExportingMetricReader`. Fits because: readers go straight into `metricReaders`.
- [`@opentelemetry/exporter-metrics-otlp-http`](https://www.npmjs.com/package/@opentelemetry/exporter-metrics-otlp-http) (Apache-2.0): OTLP/HTTP metrics exporter, with the temporality switch. Fits because: one option instead of a layer.

## Notes and gaps

- Instrument definitions in better-effect code are `meter.createCounter` / `createHistogram` / `createUpDownCounter` calls at module level; the API returns no-op instruments until the SDK starts, so order of imports does not matter.
- Frequency tables and summaries (upstream metric kinds without an OTel instrument) are covered by C10 `Metric`.

---
<!-- file: api/packages/opentelemetry/OtelTracer.md -->

# packages/opentelemetry/OtelTracer → better-effect

Upstream purpose: Makes upstream's private span interface produce real OpenTelemetry spans, and back again: service tags for the OTel tracer, provider, trace flags and trace state; layers that install the bridge on the global or a given provider; a way to build an external parent span from a trace and span id; a way to fetch the current OTel span; and a span class that wraps an OTel span.

Module disposition: standard → `trace.getTracer(name)`, `trace.getActiveSpan()`, `trace.setSpanContext(…)` from `@opentelemetry/api`; op code uses `withSpan(name, op)` from `@better-effect/opentelemetry`, which starts OTel spans itself

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OtelTracer` | class | `standard` | `const tracer = trace.getTracer('billing', '1.4.0')` | A service tag around one object that the API hands out for free |
| `OtelTracerProvider` | class | `standard` | `const provider = trace.getTracerProvider()`; your own: `new NodeSDK({ resource, spanProcessors })` | Same idea. Built by `NodeSDK` unless you need a second provider |
| `OtelTraceFlags` | class | `standard` | `span.spanContext().traceFlags`, compared with `TraceFlags.SAMPLED` (from `@opentelemetry/api`) | Upstream stores the flags as a span annotation; OpenTelemetry keeps them on the span context |
| `OtelTraceState` | class | `standard` | `createTraceState('vendor=abc')` from `@opentelemetry/api`; read back with `span.spanContext().traceState?.serialize()` | Same: a field of the span context, not a service |
| `make` | const | `not-needed` | Nothing to build: `withSpan('charge', chargeOp)` from `@better-effect/opentelemetry` starts an OTel span, runs the op with it active and ends it with the right status | The bridge from upstream's span type to OTel. `withSpan` calls the tracer itself, so there is nothing to bridge. Instrumentation scope name reported by `withSpan`: Q-C24-03 |
| `makeExternalSpan` | const | `standard` | `const parent = trace.setSpanContext(context.active(), { traceId, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true })`; from incoming headers: `propagation.extract(context.active(), headers)` | Builds a parent from raw ids. OTel's remote span context is exactly this record. How an op gets that parent is Q-C40-01 (see `withSpanContext`) |
| `layerGlobalProvider` | const | `standard` | `trace.getTracerProvider()` | Looks up the global provider; that is the whole layer |
| `layerTracer` | const | `standard` | `provider.getTracer('billing', version)` | Asks a provider for a named tracer |
| `layerGlobalTracer` | const | `standard` | `trace.getTracer('billing')` | The two lines above composed |
| `layerGlobal` | const | `not-needed` | Nothing to install: `import { withSpan } from '@better-effect/opentelemetry'`; `withSpan` uses the global API unless told otherwise | Installs the bridge on the global tracer. No bridge, nothing to install |
| `layerWithoutOtelTracer` | const | `not-needed` | Nothing: no bridge to install, no separate tracer service to leave out | The bridge without the tracer service, for callers who supply their own |
| `layer` | const | `not-needed` | Nothing: register a provider once with `new NodeSDK({ spanProcessors }).start()` and call `withSpan` | Bridge plus a tracer from a given provider. Provider setup is the SDK's job |
| `currentOtelSpan` | const | `standard` | `trace.getActiveSpan()?.setAttribute('order.id', id)` | Upstream fails with a no-such-element error when there is no span. The API returns `undefined`, so a missing span is an optional chain, not a failure type |
| `withSpanContext` | const | `open` | Today: `await context.with(trace.setSpanContext(context.active(), spanContext), async () => unwrap(await run(op, deps)))`; from headers: `context.with(propagation.extract(context.active(), headers), () => run(op, deps))` | Q-C40-01: does `withSpan` take an explicit remote parent (for example `withSpan('handle', op, { parent: spanContext })`, tied to Q-C12-02 span options), or is `context.with` the only supported spelling? The `context.with` form needs a context manager that survives `await` (AsyncLocalStorage on Node; see Q-C40-02 for browsers) R6: becomes `package` once ⚑ D-42 (recommended, not decided) is confirmed. |
| `OtelSpan` | class | `not-needed` | Nothing: a span in better-effect already is an OTel span; read it with `trace.getActiveSpan()` or hold the one you started with `tracer.startActiveSpan('loadUser', (span) => …)` | A class that wraps an OTel span so it satisfies upstream's span interface and records its status. No second span interface exists here |
| `populateContext` | const | `standard` | `const ctx = trace.setSpan(context.active(), span)`; for a remote parent `trace.setSpanContext(context.active(), spanContext)` | Builds the OTel context that makes a span the parent. Both calls are in the API |

## You already have this

**An open standard does this (`standard`)** (10)

- `OtelTracer.OtelTracer` → `const tracer = trace.getTracer('billing', '1.4.0')`
- `OtelTracer.OtelTracerProvider` → `const provider = trace.getTracerProvider()`; your own: `new NodeSDK({ resource, spanProcessors })`
- `OtelTracer.OtelTraceFlags` → `span.spanContext().traceFlags`, compared with `TraceFlags.SAMPLED` (from `@opentelemetry/api`)
- `OtelTracer.OtelTraceState` → `createTraceState('vendor=abc')` from `@opentelemetry/api`; read back with `span.spanContext().traceState?.serialize()`
- `OtelTracer.makeExternalSpan` → `const parent = trace.setSpanContext(context.active(), { traceId, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true })`; from incoming headers: `propagation.extract(context.active(), headers)`
- `OtelTracer.layerGlobalProvider` → `trace.getTracerProvider()`
- `OtelTracer.layerTracer` → `provider.getTracer('billing', version)`
- `OtelTracer.layerGlobalTracer` → `trace.getTracer('billing')`
- `OtelTracer.currentOtelSpan` → `trace.getActiveSpan()?.setAttribute('order.id', id)`
- `OtelTracer.populateContext` → `const ctx = trace.setSpan(context.active(), span)`; for a remote parent `trace.setSpanContext(context.active(), spanContext)`

**The concept disappears; write this instead (`not-needed`)** (5)

- `OtelTracer.make` → Nothing to build: `withSpan('charge', chargeOp)` from `@better-effect/opentelemetry` starts an OTel span, runs the op with it active and ends it with the right status
- `OtelTracer.layerGlobal` → Nothing to install: `import { withSpan } from '@better-effect/opentelemetry'`; `withSpan` uses the global API unless told otherwise
- `OtelTracer.layerWithoutOtelTracer` → Nothing: no bridge to install, no separate tracer service to leave out
- `OtelTracer.layer` → Nothing: register a provider once with `new NodeSDK({ spanProcessors }).start()` and call `withSpan`
- `OtelTracer.OtelSpan` → Nothing: a span in better-effect already is an OTel span; read it with `trace.getActiveSpan()` or hold the one you started with `tracer.startActiveSpan('loadUser', (span) => …)`

**Open; today's spelling shown, decision recorded (`open`)** (1)

- `OtelTracer.withSpanContext` → Today: `await context.with(trace.setSpanContext(context.active(), spanContext), async () => unwrap(await run(op, deps)))`; from headers: `context.with(propagation.extract(context.active(), headers), () => run(op, deps))`

## Use these instead

`OtelTracer`: four service tags, five layers and a wrapper class, to carry an object `trace.getTracer()` returns in one call.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the OpenTelemetry API: tracer, meter, context, propagation. Fits because: op code and `withSpan` call it directly; vendor-neutral, no wrapper (CC-07, ST-16).
- [`@opentelemetry/sdk-trace`](https://www.npmjs.com/package/@opentelemetry/sdk-trace) (Apache-2.0): Node tracer provider (`NodeTracerProvider`). Fits because: use it when you want a provider without the whole `NodeSDK`.
- [`@opentelemetry/context-async-hooks`](https://www.npmjs.com/package/@opentelemetry/context-async-hooks) (Apache-2.0): AsyncLocalStorage-based context manager. Fits because: what keeps the active span across `await` on Node; `NodeSDK` registers it for you.

## Notes and gaps

- Q-C40-01 (new): explicit remote parent for `withSpan`; related to Q-C12-02 (`withSpan` span options) and Q-C24-03 (scope name).
- No span annotations, no `Exit` mapping: `withSpan` sets span status ERROR for a typed failure and records the exception for a defect; an aborted op ends the span without error status (to confirm with `withSpan`'s design; not a new question).
- `setStatus` / `recordException` on the upstream span wrapper map to the same-named methods on a real OTel span.

---
<!-- file: api/packages/opentelemetry/Resource.md -->

# packages/opentelemetry/Resource → better-effect

Upstream purpose: Builds the OpenTelemetry resource (the identity of the emitting service) as a service: from a name, version and attributes; from the standard `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` environment variables; or an empty one. Adds attributes naming upstream itself as the telemetry SDK.

Module disposition: standard → `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0' })` from `@opentelemetry/resources`; env vars are read by the SDK's default detectors

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Resource` | class | `standard` | `const resource: Resource = resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing' })` (`Resource` type from `@opentelemetry/resources`) | A service tag around the resource object; here it is a constant passed to the SDK constructor, so no op ever sees it |
| `layer` | const | `standard` | `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0', 'deployment.environment.name': 'prod' })` | Name, optional version, extra attributes: one object literal |
| `configToAttributes` | const | `standard` | `{ ...extra, [ATTR_SERVICE_NAME]: 'billing' }` (a plain object spread) | Upstream also adds `telemetry.sdk.*` attributes that name itself; the stock SDK adds its own, so you do not write them |
| `layerFromEnv` | const | `standard` | Default in `NodeSDK`: it reads `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` itself. Explicit: `detectResources({ detectors: [envDetector] }).merge(resourceFromAttributes(extra))` | Env-var parsing with a warning on bad input. The standard detectors exist for exactly this. Fetch-only runtimes without `process.env` pass attributes explicitly (Q-C24-02) |
| `layerEmpty` | const | `standard` | `emptyResource()` from `@opentelemetry/resources` | For tests that want a resource and no identity |

## You already have this

**An open standard does this (`standard`)** (5)

- `Resource.Resource` → `const resource: Resource = resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing' })` (`Resource` type from `@opentelemetry/resources`)
- `Resource.layer` → `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0', 'deployment.environment.name': 'prod' })`
- `Resource.configToAttributes` → `{ ...extra, [ATTR_SERVICE_NAME]: 'billing' }` (a plain object spread)
- `Resource.layerFromEnv` → Default in `NodeSDK`: it reads `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` itself. Explicit: `detectResources({ detectors: [envDetector] }).merge(resourceFromAttributes(extra))`
- `Resource.layerEmpty` → `emptyResource()` from `@opentelemetry/resources`

## Use these instead

`Resource`: a service whose only job is to hold a service name. `resourceFromAttributes` holds it for free.

- [`@opentelemetry/resources`](https://www.npmjs.com/package/@opentelemetry/resources) (Apache-2.0): `resourceFromAttributes`, `envDetector`, `emptyResource`. Fits because: builds the resource without a service tag.
- [`@opentelemetry/semantic-conventions`](https://www.npmjs.com/package/@opentelemetry/semantic-conventions) (Apache-2.0): attribute-name constants (`ATTR_SERVICE_NAME`). Fits because: typo-proof names, plain strings at runtime.
- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (Apache-2.0): one-call SDK setup for Node (`new NodeSDK({ … }).start()`). Fits because: composition-root code only; `resource`, `spanProcessors`, `metricReaders`, `logRecordProcessors` (C24).

## Notes and gaps

- Attribute keys come from `@opentelemetry/semantic-conventions` constants (`ATTR_SERVICE_NAME`, `ATTR_SERVICE_VERSION`); in code that must stay tiny the literal strings `'service.name'` and `'service.version'` are identical.

---
<!-- file: api/packages/opentelemetry/WebSdk.md -->

# packages/opentelemetry/WebSdk → better-effect

Upstream purpose: Browser counterpart of the Node set-up: a configuration object (here the service name is required), a tracer-provider layer, and a layer that wires traces, metrics and logs from processors and readers into upstream's tracer, metrics and logger.

Module disposition: standard → `new TracerProvider({ resource, spanProcessors })` from `@opentelemetry/sdk-trace`, registered with `trace.setGlobalTracerProvider(provider)`; `MeterProvider` and `LoggerProvider` for the other signals

Package fate: see package summary (`opentelemetry/index`): not needed

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Configuration` | interface | `standard` | No single type: `{ resource, spanProcessors }` for `TracerProvider`, `{ resource, readers }` for `MeterProvider`, `{ resource, processors }` for `LoggerProvider` | The browser SDK is a set of providers, not one class with one config. A small `setupTelemetry(config)` function in your app is the right size |
| `layerTracerProvider` | const | `standard` | `const provider = new TracerProvider({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))] }); trace.setGlobalTracerProvider(provider)`; at page hide: `await provider.forceFlush()` | Provider plus flush-then-shutdown on close. In a browser, shutdown is `pagehide` / `visibilitychange`, not scope exit. Browser flush timing is part of Q-C24-02 |
| `layer` | const | `standard` | `trace.setGlobalTracerProvider(tracerProvider); metrics.setGlobalMeterProvider(new MeterProvider({ resource, readers })); logs.setGlobalLoggerProvider(new LoggerProvider({ resource, processors })); context.setGlobalContextManager(new ZoneContextManager().enable())` | One function in the app's entry file. The context-manager line matters: a browser has no AsyncLocalStorage, so without a zone-style manager a span does not stay active across `await`. Recorded as Q-C40-02 (and the setup question Q-C24-02) |

## You already have this

**An open standard does this (`standard`)** (3)

- `WebSdk.Configuration` → No single type: `{ resource, spanProcessors }` for `TracerProvider`, `{ resource, readers }` for `MeterProvider`, `{ resource, processors }` for `LoggerProvider`
- `WebSdk.layerTracerProvider` → `const provider = new TracerProvider({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))] }); trace.setGlobalTracerProvider(provider)`; at page hide: `await provider.forceFlush()`
- `WebSdk.layer` → `trace.setGlobalTracerProvider(tracerProvider); metrics.setGlobalMeterProvider(new MeterProvider({ resource, readers })); logs.setGlobalLoggerProvider(new LoggerProvider({ resource, processors })); context.setGlobalContextManager(new ZoneContextManager().enable())`

## Use these instead

`WebSdk`: the browser edition of a layer that builds a provider. The provider is three lines; the layer is the part that needs a diagram.

- [`@opentelemetry/sdk-trace`](https://www.npmjs.com/package/@opentelemetry/sdk-trace) (Apache-2.0): browser tracer provider. Fits because: the web counterpart of `NodeSDK`'s tracer.
- [`@opentelemetry/context-zone`](https://www.npmjs.com/package/@opentelemetry/context-zone) (Apache-2.0): zone.js-based context manager for browsers. Fits because: keeps the active span across `await` in a browser (see Q-C40-02).
- [`@opentelemetry/exporter-trace-otlp-http`](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) (Apache-2.0): OTLP/HTTP span exporter. Fits because: replaces upstream's home-grown exporter (C24).

## Notes and gaps

- Q-C40-02 (new): without AsyncLocalStorage (browsers, and Workers unless `nodejs_compat` ALS is on), the active-context approach loses the parent of a nested `withSpan` span after the first `await`. Options: (a) rely on `@opentelemetry/context-zone` in browsers and document it; (b) have `withSpan` pass the current span through the op's `ctx` so nesting works with no context manager; (c) both. Which does `@better-effect/opentelemetry` support? Related: Q-C24-02 (recommended OTel setup on fetch-only runtimes).
- Browser OTLP needs CORS on the collector, or the relay recipe from C24.

---
<!-- file: api/packages/opentelemetry/index.md -->

# packages/opentelemetry/index → better-effect

Upstream purpose: Barrel of `@effect/opentelemetry`: a bridge that makes upstream's own tracer, logger and metric registry emit OpenTelemetry data, plus helpers to build the SDK resource, tracer provider, log provider and metric readers. The Node and web SDK setup modules are left out of the barrel because their trace SDK peers are optional.

Module disposition: standard → `@opentelemetry/api` called directly from op code and `withSpan(name, op)` from `@better-effect/opentelemetry`; the stock OpenTelemetry SDK configured once at the composition root (CC-07, ST-16, ST-17; C24)

Package fate: not needed. There is no `@better-effect/opentelemetry` and no bridge package: `@better-effect/opentelemetry` stays what G2 says it is (`withSpan`, automatic span names, version attribute). Upstream needs a bridge because its spans, logs and metrics live in private formats; better-effect emits through `@opentelemetry/api` in the first place, so the stock SDK exports everything with no translation layer. SDK setup is `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors })` (C24), shown row by row in this batch.

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OtelLogger` | namespace-re-export | `standard` | `logs.getLogger('billing').emit({ severityNumber: SeverityNumber.WARN, body: 'slow query' })` (`logs`, `SeverityNumber` from `@opentelemetry/api-logs`) | See `OtelLogger` (this batch). Whether better-effect has an ambient logger at all is Q-C09-06 |
| `OtelMetrics` | namespace-re-export | `standard` | `metrics.getMeter('billing').createCounter('invoices.sent').add(1)` (`metrics` from `@opentelemetry/api`) | See `OtelMetrics` (this batch). Instruments are SDK-native, so no producer is needed (C10 `Metric`) |
| `OtelTracer` | namespace-re-export | `standard` | `trace.getTracer('billing')` for hand-written spans; in op code `withSpan('charge', op)` from `@better-effect/opentelemetry` | See `OtelTracer` (this batch) |
| `Resource` | namespace-re-export | `standard` | `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0' })` (`@opentelemetry/resources`, `@opentelemetry/semantic-conventions`) | See `Resource` (this batch) |

## You already have this

The whole package is a recipe between two telemetry vocabularies. With one vocabulary there is nothing to adapt.

**An open standard does this (`standard`)** (4)

- `opentelemetry.OtelLogger` → `logs.getLogger('billing').emit({ severityNumber: SeverityNumber.WARN, body: 'slow query' })` (`logs`, `SeverityNumber` from `@opentelemetry/api-logs`)
- `opentelemetry.OtelMetrics` → `metrics.getMeter('billing').createCounter('invoices.sent').add(1)` (`metrics` from `@opentelemetry/api`)
- `opentelemetry.OtelTracer` → `trace.getTracer('billing')` for hand-written spans; in op code `withSpan('charge', op)` from `@better-effect/opentelemetry`
- `opentelemetry.Resource` → `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0' })` (`@opentelemetry/resources`, `@opentelemetry/semantic-conventions`)

## Use these instead

<!-- voice3 30 Nov -->
**Recipe package (DL-74, 30 Nov):** the OpenTelemetry setup at the composition root is a recipe package candidate: the SDK wiring sample, the resource attributes and the agent guide section, tested on CI (QG-16). There is no error-code table to carry here, so whether this one becomes a package or stays a docs recipe is part of Q-RP-01.


`@effect/opentelemetry`: a wrapper so your tracing can wear the same costume as everything else. `@opentelemetry/api` was already right there.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the OpenTelemetry API: tracer, meter, context, propagation. Fits because: op code and `withSpan` call it directly; vendor-neutral, no wrapper (CC-07, ST-16).
- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (Apache-2.0): one-call SDK setup for Node (`new NodeSDK({ … }).start()`). Fits because: composition-root code only; `resource`, `spanProcessors`, `metricReaders`, `logRecordProcessors` (C24).
- [`@opentelemetry/resources`](https://www.npmjs.com/package/@opentelemetry/resources) (Apache-2.0): `resourceFromAttributes`, `envDetector`, `emptyResource`. Fits because: builds the resource without a service tag.

## Notes and gaps

- Fate is stated once here for the whole package; the other seven modules refer to it.
- The barrel deliberately omits `NodeSdk` and `WebSdk`; both are covered in this batch as `standard` (`NodeSDK`, `TracerProvider`).
- Composition root in full: `const sdk = new NodeSDK({ resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing' }), spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())] }); sdk.start()`. Flushing at exit is Q-C24-01.
- Q-C40-01 and Q-C40-02 (new in this batch) are recorded on `OtelTracer#withSpanContext` and `WebSdk#layer`.

---
<!-- file: api/packages/platform/node/NodeStdio.md -->

# packages/platform/node/NodeStdio → better-effect

Upstream purpose: Node wrapper (`@effect/platform-node`) that re-exports the shared standard-I/O service layer: arguments, standard input as a stream, standard output and error as sinks.

Module disposition: platform → `process.argv`, `process.stdin`, `process.stdout`, `process.stderr` (C11 `Stdio`)

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const args = process.argv.slice(2); const input = await text(process.stdin); process.stdout.write(out); const isTty = process.stdout.isTTY === true` (`text` from `node:stream/consumers`) | Provides the standard-I/O service from the Node process object. Same row as `node-shared/NodeStdio#layer` (C34). Tests that must not touch real stdio take `deps: { out: (s: string) => void }` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeStdio.layer` → `const args = process.argv.slice(2); const input = await text(process.stdin); process.stdout.write(out); const isTty = process.stdout.isTTY === true` (`text` from `node:stream/consumers`)

## Use these instead

`NodeStdio.layer`: a layer so you can ask for `process.stdout` through a service instead of just saying `process.stdout`.

Nothing to install: the globals above. Optional:
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (MIT): interactive prompts (text, select, confirm, spinner). Fits because: async functions over stdin/stdout; same pick as C14.

## Notes and gaps

- Wrapper module; the implementation row is `node-shared/NodeStdio` (C34).

---
<!-- file: api/packages/platform/node/NodeStream.md -->

# packages/platform/node/NodeStream → better-effect

Upstream purpose: Node wrapper that star-re-exports the shared stream conversions: Node readable and duplex streams to upstream streams and channels, back again, and collecting a stream into a string or byte array.

Module disposition: platform → a Node `Readable` is already an `AsyncIterable`; `Readable.toWeb` / `Readable.fromWeb` / `Duplex.toWeb` (`node:stream`) and `text` / `buffer` / `arrayBuffer` (`node:stream/consumers`)

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `platform` | `for await (const chunk of readable) { … }`; `Readable.toWeb(readable)` / `Readable.fromWeb(webStream)`; `const s = await text(readable)`; with operators `await collect(map(readable, parse))` from `@better-effect/stream` | Star re-export of `@effect/platform-node-shared/NodeStream`: stream/duplex/readable conversions, `toString` / `toUint8Array` collectors and the max-bytes error. Every name has its own row in `node-shared/NodeStream` (C34); the byte-limit error is an app-declared `NamedError` there. One row here covers the re-export |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeStream.*` → `for await (const chunk of readable) { … }`; `Readable.toWeb(readable)` / `Readable.fromWeb(webStream)`; `const s = await text(readable)`; with operators `await collect(map(readable, parse))` from `@better-effect/stream`

## Use these instead

`NodeStream.*`: Node streams were already async iterables; this is the recipe for a thing that already fits.

Nothing to install: `node:stream` and `node:stream/consumers` cover every row. No third-party package is recommended.

## Notes and gaps

- Rule-covered: the single `*` row stands for every name of `node-shared/NodeStream`, whose rows are in the C34 ledger. This batch adds no new disposition for them.
- Use-these-instead for this module: the built-ins above are enough; no third-party package is recommended.

---
<!-- file: api/packages/platform/node/NodeTerminal.md -->

# packages/platform/node/NodeTerminal → better-effect

Upstream purpose: Node wrapper for the terminal service: reading lines and key presses from standard input, writing to standard output, reporting columns and rows, and a layer that provides it.

Module disposition: platform → `node:readline/promises` (`createInterface`, `rl.question`), `readline.emitKeypressEvents`, `process.stdout.columns` / `rows` (C11 `Terminal`)

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }` | Builds the terminal service from a stdin/stdout pair (optionally a quit predicate). `question` takes an `AbortSignal`, so cancelling the op closes the prompt. Same as `node-shared/NodeTerminal#make` (C34) |
| `layer` | const | `not-needed` | nothing to provide; columns and rows: `const { columns, rows } = process.stdout`; raw key presses: `readline.emitKeypressEvents(process.stdin); process.stdin.setRawMode?.(true); process.stdin.on('keypress', (chunk, key) => …)` | The ready-made layer for the default quit key. A terminal fake in a test is `deps: { ask: (q: string) => Promise<string> }` returning canned answers R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (2)

- `NodeTerminal.make` → `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }`
- `NodeTerminal.layer` → nothing to provide; columns and rows: `const { columns, rows } = process.stdout`; raw key presses: `readline.emitKeypressEvents(process.stdin); process.stdin.setRawMode?.(true); process.stdin.on('keypress', (chunk, key) => …)`

## Use these instead

`NodeTerminal`: a service that asks the terminal what the terminal already told `process.stdout`.

Nothing to install for line input: `node:readline/promises`. Optional:
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (MIT): interactive prompts (text, select, confirm, spinner). Fits because: async functions over stdin/stdout; same pick as C14.
- [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) (MIT): modular interactive prompts. Fits because: async functions; the same family C14 recommends.

## Notes and gaps

- Wrapper; implementation rows in `node-shared/NodeTerminal` (C34).
- Prompts for CLI apps: C14 (CLI: bring a library; Q-C14-01).

---
<!-- file: api/packages/platform/node/NodeWS.md -->

# packages/platform/node/NodeWS → better-effect

Upstream purpose: Node wrapper that star-re-exports the `ws` package, and a layer that supplies a WebSocket constructor to upstream's socket service.

Module disposition: platform → the global `WebSocket` for clients (Node 24+); for servers `import { WebSocketServer } from 'ws'`

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `platform` | client: `const ws = new WebSocket(url)` (global); server and client options the global lacks: `import { WebSocketServer, type WebSocket } from 'ws'` | Star re-export of the `ws` package: every name is reachable by importing `ws` directly. One row covers it because none belongs to upstream. Same as `node-shared/NodeWS#*` (C34) |
| `layerWebSocketConstructor` | const | `platform` | `const open = (url: string) => new WebSocket(url)` as a dep: `deps: { ws: (url: string) => WebSocket }`; the `ws` flavour when you need headers: `new WS(url, { headers })` | Supplies the constructor the socket service will call, so tests can swap it. Here the constructor is a plain function field in `deps`; a fake socket in a test is an `EventTarget` subclass. Recipes: C30 `openWebSocket(url)`; bridge to streams Q-C30-02 |

## You already have this

**The runtime already does this (`platform`)** (2)

- `NodeWS.*` → client: `const ws = new WebSocket(url)` (global); server and client options the global lacks: `import { WebSocketServer, type WebSocket } from 'ws'`
- `NodeWS.layerWebSocketConstructor` → `const open = (url: string) => new WebSocket(url)` as a dep: `deps: { ws: (url: string) => WebSocket }`; the `ws` flavour when you need headers: `new WS(url, { headers })`

## Use these instead

`NodeWS`: `export * from 'ws'` and a layer that hands out `new WebSocket`. The import path got longer; the library stayed the same.

Nothing to install for the default client path: the global `WebSocket`. Optional:
- [`ws`](https://www.npmjs.com/package/ws) (MIT): WebSocket server and client for Node. Fits because: plain events; the library upstream re-exports under its own name.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): runtime-neutral WebSocket server hooks. Fits because: plain async functions on Node, Bun, Deno and Workers.
- [`partysocket`](https://www.npmjs.com/package/partysocket) (MIT): reconnecting WebSocket client. Fits because: same API as `WebSocket`; handles retry and buffering.

## Notes and gaps

- Recorded `platform` to match `node-shared/NodeWS` (C34).

---
<!-- file: api/packages/platform/node/NodeWorker.md -->

# packages/platform/node/NodeWorker → better-effect

Upstream purpose: Node support for upstream's worker service: wraps a worker thread or a child process so messages can be posted, received and errors reported; shuts it down politely with a close message and a timeout before killing it; and a layer that pairs this with a function that spawns workers by numeric id.

Module disposition: platform → `new Worker(new URL('./job.ts', import.meta.url), { workerData })` from `node:worker_threads`; `postMessage(value, transferList)`; pools stay Q-C10-02 (`tinypool` / `piscina` today); C30 workers → platform

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerPlatform` | const | `not-needed` | `const w = new Worker(new URL('./job.ts', import.meta.url)); w.postMessage({ pixels }, [pixels.buffer]); w.on('message', onResult)`; child process variant: `const child = fork('./job.ts'); child.send(msg); child.on('message', onResult)` | Teaches the service to talk to a `Worker` or a forked child: post (or send), kill, message, messageerror, error and exit events, and a graceful close (send a close message, wait for exit up to a timeout, then terminate or `SIGKILL`). Plain events; failures are the app's `WorkerFailed { phase, cause }` tag from C30 R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layer` | const | `platform` | `const spawn = (id: number) => new Worker(new URL('./job.ts', import.meta.url), { workerData: { id } })`; N workers: `Array.from({ length: n }, (_, i) => spawn(i))`; teardown: `await using` with `[Symbol.asyncDispose]() { return w.terminate() }` | Pairs the platform with a spawner function. The spawner is the function above; a pool of N with task queueing is the open pool question Q-C10-02 (`tinypool` / `piscina` today) |

## You already have this

**The runtime already does this (`platform`)** (2)

- `NodeWorker.layerPlatform` → `const w = new Worker(new URL('./job.ts', import.meta.url)); w.postMessage({ pixels }, [pixels.buffer]); w.on('message', onResult)`; child process variant: `const child = fork('./job.ts'); child.send(msg); child.on('message', onResult)`
- `NodeWorker.layer` → `const spawn = (id: number) => new Worker(new URL('./job.ts', import.meta.url), { workerData: { id } })`; N workers: `Array.from({ length: n }, (_, i) => spawn(i))`; teardown: `await using` with `[Symbol.asyncDispose]() { return w.terminate() }`

## Use these instead

`NodeWorker`: a platform layer, a spawner layer, and a merge of both, to call `new Worker`.

Nothing to install for one worker: `node:worker_threads`. For pools:
- [`tinypool`](https://www.npmjs.com/package/tinypool) (MIT): worker-thread pool for Node (what Vitest itself uses). Fits because: tasks in, results out, no scheduler vocabulary; the pool question stays open as Q-C10-02.
- [`piscina`](https://www.npmjs.com/package/piscina) (MIT): worker-thread pool with queueing and abort signals. Fits because: takes an `AbortSignal` per task.
- [`comlink`](https://www.npmjs.com/package/comlink) (Apache-2.0): RPC-style calls over `postMessage`. Fits because: typed calls across a port without a runtime; typed alternative in C27 is oRPC's `message-port`.

## Notes and gaps

- Q-C10-02 (existing): pool primitive. This module adds no new question.
- Cleanup: a worker is a disposable resource; wrap it in an object with `[Symbol.asyncDispose]` so `await using` terminates it on every exit path (Resources and cleanup page).

---
<!-- file: api/packages/platform/node/NodeWorkerRunner.md -->

# packages/platform/node/NodeWorkerRunner → better-effect

Upstream purpose: The worker-side half: inside a worker thread or forked process, starts a message loop that hands each incoming message to a handler, tracks the handler's running work, sends replies back to the parent, logs unhandled errors, and closes on the parent's close message. Fails when not inside a worker.

Module disposition: platform → `parentPort!.on('message', async (job) => parentPort!.postMessage(await run(handle(job), deps)))` from `node:worker_threads`; typed calls across the port: oRPC `message-port` transport (C27)

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `if (isMainThread \|\| !parentPort) throw new Error('not in a worker'); parentPort.on('message', async (job) => { const r = await run(handle(job), deps); parentPort!.postMessage(r) })`; forked child: `process.on('message', …)` and `process.send!(reply)` | The worker-runner platform: reads messages from `parentPort` (or the child process channel), replies with `postMessage` (transferables allowed), closes on a close message. Unhandled op failures are `Result` values you post back; a defect is logged where you choose (Q-C09-06) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeWorkerRunner.layer` → `if (isMainThread || !parentPort) throw new Error('not in a worker'); parentPort.on('message', async (job) => { const r = await run(handle(job), deps); parentPort!.postMessage(r) })`; forked child: `process.on('message', …)` and `process.send!(reply)`

## Use these instead

`NodeWorkerRunner.layer`: ceremony around `parentPort.on('message')`. The ceremony is longer than the message loop.

Nothing to install: `node:worker_threads`. Optional:
- [`comlink`](https://www.npmjs.com/package/comlink) (Apache-2.0): expose functions across `postMessage`. Fits because: call worker functions like local async functions; check Node support before relying on it.
- [`tinypool`](https://www.npmjs.com/package/tinypool) (MIT): worker-thread pool for Node (what Vitest itself uses). Fits because: tasks in, results out, no scheduler vocabulary; the pool question stays open as Q-C10-02.

## Notes and gaps

- Pair with `NodeWorker`; the whole worker story is C30 `workers/*` (page suggestion "Workers: use the runtime").

---
<!-- file: api/packages/platform/node/Undici.md -->

# packages/platform/node/Undici → better-effect

Upstream purpose: Re-exports the `undici` HTTP client library (and its default export) under an upstream module name, so upstream's Node HTTP client can import it from one place.

Module disposition: platform → `fetch` (global, which is undici inside Node); for `Agent`, `ProxyAgent`, `MockAgent` import `undici` by its own name (C22 http → platform fetch + recipes)

Package fate: see package summary (`platform/node/index`, stated in C34): not needed. There is no `@better-effect/platform-node`; `node:` built-ins and Web APIs are called directly, and only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `platform` | `const res = await fetch(url, { signal })`; custom dispatcher: `import { Agent, ProxyAgent, MockAgent, setGlobalDispatcher } from 'undici'; setGlobalDispatcher(new Agent({ connections: 50 }))` | Star re-export of `undici`: `fetch`, `Agent`, pools, proxy and mock agents, `WebSocket`, and the rest. All of it is reachable by importing `undici` directly. Re-exporting a library under your own path pins your users to your copy; better-effect does not. The HTTP client story is C22 |

## You already have this

**The runtime already does this (`platform`)** (1)

- `Undici.*` → `const res = await fetch(url, { signal })`; custom dispatcher: `import { Agent, ProxyAgent, MockAgent, setGlobalDispatcher } from 'undici'; setGlobalDispatcher(new Agent({ connections: 50 }))`

## Use these instead

`Undici`: `export * from 'undici'`, in case `import 'undici'` was too direct.

Nothing to install for plain requests: global `fetch`. For dispatcher control:
- [`undici`](https://www.npmjs.com/package/undici) (MIT): the HTTP client behind Node's `fetch`: `Agent`, `ProxyAgent`, `MockAgent`. Fits because: the library itself, imported by its own name instead of through a re-export.
- [`msw`](https://www.npmjs.com/package/msw) (MIT): network mocking at the `fetch` level for tests. Fits because: intercepts the standard `fetch`, so ops stay unaware of it.
- [`nock`](https://www.npmjs.com/package/nock) (MIT): HTTP interception for Node tests. Fits because: alternative when you use `node:http` clients too.

## Notes and gaps

- Rule-covered: the single `*` row stands for the entire `undici` export surface (third-party names, not upstream's).
- Faking HTTP in a test: prefer a port in deps (`deps: { fetch: typeof fetch }`) and pass a stub; use `MockAgent` or msw when you need to test real `fetch` wiring.

---
<!-- file: api/packages/tools/utils/Codegen.md -->

# packages/tools/utils/Codegen → better-effect

Upstream purpose: A repository script that keeps `index.ts` barrel files in sync: it finds files carrying a `@barrel` comment (optionally with a file pattern), checks that each matched module has a top-level doc comment with exactly one version tag, collects the metadata, and rewrites the barrel as a list of namespace re-exports, reporting a typed error for a missing or duplicated tag.

Module disposition: tooling → no barrel generator unless Q-C40-04 says so: subpath exports in `package.json` (`"./*": "./src/*.ts"`), or a hand-written index of `export * as Retry from './Retry.ts'` lines checked by lint/`knip`

Package fate: not needed. There is no `@better-effect/utils`: it is upstream's private monorepo helper (barrel generator, glob service, a CLI entry) and not part of the product. Glob is `glob` from `node:fs/promises`; barrel generation is open (Q-C40-04: whether `@better-effect/*` packages ship namespace barrels at all); the CLI entry is a script run with `node scripts/…ts`.

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BarrelCodegenError` | class | `not-needed` | `throw new Error(file + ': missing top-level module comment')` in a script; if the generator ever becomes an op, `class BarrelFailed extends NamedError('BarrelFailed')<{ path: string, reason: string }> {}` | A tagged error naming the file and reason. A repo script that fails should crash with the file name; nobody catches it by tag |
| `BarrelFile` | interface | `tooling` | `type BarrelFile = { path: string, content: string }`, a local type inside the script | Describes one barrel to write: path, pattern, offset of the generated block. A plain record in the script |
| `BarrelGenerator` (interface) | interface | `open` | Today without a generator: `export * as Retry from './Retry.ts'` written by hand in `src/index.ts`, or no index at all and imports by subpath: `import * as Retry from '@better-effect/schedule/Retry'` (`"exports": { "./*": "./src/*.ts" }`) | Q-C40-04: do `@better-effect/*` packages ship namespace barrels (`import { Retry } from '@better-effect/schedule'`), subpath imports, or flat named exports? Drives whether a 30-line barrel script is needed (see `commands/codegen`). Bundlers tree-shake namespace re-exports unevenly, so this also touches QG performance goals |
| `BarrelGenerator` (const) | const | `not-needed` | Nothing: no service tag to look up (CC-03); a generator, if wanted, is `await writeBarrel(dir)` imported from a script | A tag for the generator service, so a layer can supply it |
| `layer` | const | `not-needed` | Nothing to provide: `import { glob, writeFile } from 'node:fs/promises'` | Builds the generator from the file system, path and glob services. No services, no layer (CC-08) |

## You already have this

**The concept disappears; write this instead (`not-needed`)** (3)

- `Codegen.BarrelCodegenError` → `throw new Error(file + ': missing top-level module comment')` in a script; if the generator ever becomes an op, `class BarrelFailed extends NamedError('BarrelFailed')<{ path: string, reason: string }> {}`
- `Codegen.BarrelGenerator (const)` → Nothing: no service tag to look up (CC-03); a generator, if wanted, is `await writeBarrel(dir)` imported from a script
- `Codegen.layer` → Nothing to provide: `import { glob, writeFile } from 'node:fs/promises'`

**Dev tooling does this (`tooling`)** (1)

- `Codegen.BarrelFile` → `type BarrelFile = { path: string, content: string }`, a local type inside the script

**Open; today's spelling shown, decision recorded (`open`)** (1)

- `Codegen.BarrelGenerator (interface)` → Today without a generator: `export * as Retry from './Retry.ts'` written by hand in `src/index.ts`, or no index at all and imports by subpath: `import * as Retry from '@better-effect/schedule/Retry'` (`"exports": { "./*": "./src/*.ts" }`)

## Use these instead

`Codegen`: a program that writes the index file so nobody has to type `export * as`. Typing `export * as` was, admittedly, not the hard part.

Nothing to install for the default: `package.json` `exports`. Checkers:
- [`publint`](https://www.npmjs.com/package/publint) (MIT): lints `package.json` `exports` and entry points. Fits because: checks the subpath exports that replace a hand-kept barrel.
- [`@arethetypeswrong/cli`](https://www.npmjs.com/package/@arethetypeswrong/cli) (MIT): checks that published types resolve under every module mode. Fits because: catches broken `exports` maps before users do.
- [`knip`](https://www.npmjs.com/package/knip) (ISC): finds unused files, exports and dependencies. Fits because: flags a module nobody re-exports; no codegen.

## Notes and gaps

- Q-C40-04 (new, user-owned design choice, links to the page "Installation and imports"): namespace barrels vs subpath exports vs flat exports for `@better-effect/*`; if barrels, is generation a repo script (erasable TS, run with `node scripts/barrel.ts`) or hand-kept with a lint check?
- Upstream's `@since` / stability tag parsing exists to feed its docs; our API manifest is Q-C39-01.
- `bin.ts` (the package's CLI entry, not in this batch's export list) is covered by `commands/codegen`: a script with `parseArgs`.
- Barrel-generator package `barrelsby` is not listed: last published 2023, not maintained.

---
<!-- file: api/packages/tools/utils/Glob.md -->

# packages/tools/utils/Glob → better-effect

Upstream purpose: A one-method service that expands glob patterns to file paths (with options such as the working directory and ignore patterns), a failure type that records the pattern, and a layer that implements it with the `glob` npm package.

Module disposition: platform → `glob` from `node:fs/promises`: `await Array.fromAsync(glob(pattern, { cwd, exclude }))`

Package fate: see package summary (`tools/utils/Codegen`): not needed

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GlobError` | class | `not-needed` | Nothing to catch in a script: a rejected `glob` (unreadable directory) throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))` | A pattern that matches nothing is an empty array, not an error. `GlobFailed` would be your own `NamedError` class; most scripts never need it |
| `Glob` (interface) | interface | `platform` | `const files = await Array.fromAsync(glob('packages/*/package.json', { cwd: root, exclude: ['**/node_modules/**'] }))` | `glob` from `node:fs/promises` returns an async iterator: Node 24+, also Bun and Deno through their `node:` layer. `Array.fromAsync` collects it; `for await` streams it |
| `Glob` (const) | const | `not-needed` | Nothing: no service to look up. If your own script is built from ops, it is a named dep: `deps: { glob: (pattern: string) => Promise<string[]> }` | No service tags (CC-03): a dep is a field in the declared `deps` type. A fake file list in a test is an array literal |
| `layer` | const | `not-needed` | Nothing to provide: `import { glob } from 'node:fs/promises'` | No layers (CC-08). Upstream's layer adapts the `glob` npm package, which is BlueOak-1.0.0 licensed and therefore not offered; `tinyglobby` (MIT) is |

## You already have this

**The runtime already does this (`platform`)** (1)

- `Glob.Glob (interface)` → `const files = await Array.fromAsync(glob('packages/*/package.json', { cwd: root, exclude: ['**/node_modules/**'] }))`

**The concept disappears; write this instead (`not-needed`)** (3)

- `Glob.GlobError` → Nothing to catch in a script: a rejected `glob` (unreadable directory) throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))`
- `Glob.Glob (const)` → Nothing: no service to look up. If your own script is built from ops, it is a named dep: `deps: { glob: (pattern: string) => Promise<string[]> }`
- `Glob.layer` → Nothing to provide: `import { glob } from 'node:fs/promises'`

## Use these instead

`Glob`: a service, a tag, a layer and an error class around one function call. The function call is now in the standard library.

Nothing to install: `glob` from `node:fs/promises`. Optional:
- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small glob matcher with ignore patterns. Fits because: optional: only for runtimes without the `node:fs/promises` `glob`; MIT (the `glob` package upstream wraps is BlueOak-licensed, not on our list).

## Notes and gaps

- Third copy of the same module (C38 `ai-codegen/Glob`, C39 `ai-docgen/Glob`, now `utils/Glob`); all three get the same answer.

---
<!-- file: api/packages/tools/utils/commands/codegen.md -->

# packages/tools/utils/commands/codegen → better-effect

Upstream purpose: The command-line entry for the barrel generator: takes a working directory and a file pattern (default: every `index.ts` under `src`), finds the barrel files, and processes them all in parallel.

Module disposition: tooling → a script, if Q-C40-04 wants one: `node scripts/barrel.ts --cwd packages/schedule --pattern 'src/**/index.ts'` using `parseArgs` from `node:util` and `glob` from `node:fs/promises`

Package fate: see package summary (`tools/utils/Codegen`): not needed

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `codegen` | const | `tooling` | `const { values } = parseArgs({ options: { cwd: { type: 'string', default: '.' }, pattern: { type: 'string', default: 'src/**/index.ts' } } }); const files = await Array.fromAsync(glob(values.pattern, { cwd: values.cwd })); await Promise.all(files.map(writeBarrel))` | A subcommand with a directory flag and a pattern flag, wired to the generator through a layer. Two flags need `parseArgs`, not a command framework. Only exists if Q-C40-04 chooses barrels |

## You already have this

**Dev tooling does this (`tooling`)** (1)

- `codegen.codegen` → `const { values } = parseArgs({ options: { cwd: { type: 'string', default: '.' }, pattern: { type: 'string', default: 'src/**/index.ts' } } }); const files = await Array.fromAsync(glob(values.pattern, { cwd: values.cwd })); await Promise.all(files.map(writeBarrel))`

## Use these instead

`codegen`: a command-line framework command, two flags, one layer, to run a loop over files.

Nothing to install: `node:util` `parseArgs`, `node:fs/promises` `glob`. Optional:
- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small glob matcher with ignore patterns. Fits because: optional: only for runtimes without the `node:fs/promises` `glob`; MIT (the `glob` package upstream wraps is BlueOak-licensed, not on our list).
- [`citty`](https://www.npmjs.com/package/citty) (MIT): tiny CLI framework. Fits because: if the script grows subcommands; same pick as C14.

## Notes and gaps

- Concurrency: `Promise.all` over the files is the unbounded `forEach` upstream uses; use `mapOp` from `@better-effect/stream` with a limit when the file count is large.

---
<!-- file: api/packages/vitest/index.md -->

# packages/vitest/index → better-effect

Upstream purpose: `@effect/vitest`: wraps the Vitest test API so a test body can be an Effect program: tests run with a scope and a controllable clock and console, suites can build a layer once (or per test), flaky tests are retried, and property tests take schemas as generators. Also re-exports all of Vitest.

Module disposition: tooling → `vitest` itself, plus `@better-effect/test` (`fakeClock`, `fakeDeps`) and `fast-check`: tests are plain `it('…', async () => { … })` calling `run(op, deps, { clock })`

Package fate: merged into `@better-effect/test` and Vitest. There is no `@better-effect/vitest`: a test is an async function, so there is nothing to wrap. `fakeClock()` replaces the test clock (DL-08), `fakeDeps<Deps>({ … })` replaces test layers, Vitest's own `retry` option replaces `flakyTest`, `fast-check` replaces `prop`. One new decision: a suite-wide shared deps helper (Q-C40-05).

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `tooling` | `import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'` | Star re-export of the whole `vitest` package, so one import gives you Vitest and the wrapped `it`. Import Vitest from `vitest`; there is no second `it` to confuse it with |
| `API` | type | `tooling` | `import type { TestAPI } from 'vitest'` | Alias for Vitest's own test-function type |
| `Vitest` | namespace | `not-needed` | Nothing to type: `it('name', async (ctx) => { … })`; extra context via `it.extend<{ clock: FakeClock }>({ … })` | A namespace of types for tests that return effects (`TestFunction`, `Tester`, `Methods`, arbitrary value helpers). Test functions return a promise or nothing; no environment parameter exists |
| `addEqualityTesters` | const | `not-needed` | Nothing to register: plain data compares with `expect(a).toEqual(b)`; failures with `expect(r).toEqual({ kind: 'failure', error: new NotFound({ id }) })` | Registers equality for upstream's structural-equality data types. better-effect data is plain objects, arrays, `Map`s and `Date`s, which Vitest already compares |
| `beforeAll` | const | `tooling` | `beforeAll(async () => { server = await start() })`; teardown by returning a function: `beforeAll(async () => { const s = await start(); return async () => { await s.stop() } })` | Upstream's version lets the hook body be an effect with a scope. The stock hook takes an async function and an optional cleanup return |
| `beforeEach` | const | `tooling` | `beforeEach(async () => { clock = fakeClock() })` | Same wrapping for the per-test hook |
| `effect` | const | `package` | `it('retries', async () => { const clock = fakeClock(); const p = run(charge, deps, { clock }); await clock.advance(2_000); expect(await p).toEqual({ kind: 'ok', value: receipt }) })` (`fakeClock` from `@better-effect/test`; surface to confirm: Q-P03-05) (shorthand: `expectOk(await p)`, ⚑ D-53) | Runs an effect inside a scope with the test clock and a recording console installed. The scope is `await using` in the test body, the clock is `fakeClock()`, the console is a logger port in deps (Q-C09-06). `it.effect.each` is `it.for(cases)`; `skip`, `only`, `skipIf`, `runIf`, `fails` are Vitest's own. Timeout vs fakeClock: Q-P03-04 |
| `live` | const | `platform` | `it('hits the real clock', async () => { await run(op, deps) })` | The variant that keeps the real clock. That is what a plain `it` does: no fake clock unless you pass one |
| `layer` | const | `package` | `let deps: Deps; beforeAll(async () => { deps = await buildDeps() }); afterAll(async () => { await deps.db[Symbol.asyncDispose]() })`; per test: `await using deps = await buildDeps()`; fakes: `fakeDeps<Deps>({ db })` | Builds a layer once for a describe block (or per test with `buildPerTest`), shares it across the tests inside and disposes it afterwards. The sharing is `beforeAll` / `afterAll`, or a lazy handle (N-C09-05 `lazy`). Q-C40-05: should `@better-effect/test` offer one helper for build-once, dispose-after, per-suite or per-test, instead of spelling it by hand? ⚑ D-53 / Q-C40-05 (recommended, not decided): suite-shared deps are written by hand and `@better-effect/test` ships no suite helper (S-test-20); this row is then `tooling` (vitest hooks plus `wire`). |
| `flakyTest` | const | `tooling` | `it('eventually passes', { retry: 10, timeout: 30_000 }, async () => { … })` | Retries a test body up to ten times while under a time budget. Vitest's `retry` test option does this; for retrying one step inside a test use `retry(op, { times: 10 })` from `@better-effect/schedule` |
| `prop` | const | `tooling` | `import { fc, it } from '@fast-check/vitest'; it.prop([fc.string()])('round trips', (s) => { expect(decodeText(encodeText(s))).toBe(s) })`; async: `await fc.assert(fc.asyncProperty(fc.string(), async (s) => { … }))` | Property tests that accept schemas as generators. Standard Schema validators cannot be turned into generators (no structural introspection, C18 / C28), so pass `fast-check` arbitraries; for schema-derived generators use a library that targets your validator |
| `it` | const | `tooling` | `import { it } from 'vitest'` | Vitest's `it` with the effect, live, layer, flaky and prop members attached. Everything it adds is covered above |
| `makeMethods` | const | `not-needed` | `const test = it.extend<{ clock: FakeClock }>({ clock: async ({}, use) => { await use(fakeClock()) } })`; then `test('uses clock', async ({ clock }) => { … })` | Builds the extended `it` for a custom Vitest test API (for example one made with `it.extend`). Vitest fixtures already carry per-test values, with cleanup after `use` |
| `describeWrapped` | const | `platform` | `describe('retry', () => { it('…', async () => { … }) })` | A `describe` whose callback receives the extended `it`. The ordinary `it` is the extended one |

## You already have this

**Provided by another `@better-effect/*` package (`package`)** (2)

- `vitest.effect` → `it('retries', async () => { const clock = fakeClock(); const p = run(charge, deps, { clock }); await clock.advance(2_000); expect(await p).toEqual({ kind: 'ok', value: receipt }) })` (`fakeClock` from `@better-effect/test`; surface to confirm: Q-P03-05) (shorthand: `expectOk(await p)`, ⚑ D-53)
- `vitest.layer` → `let deps: Deps; beforeAll(async () => { deps = await buildDeps() }); afterAll(async () => { await deps.db[Symbol.asyncDispose]() })`; per test: `await using deps = await buildDeps()`; fakes: `fakeDeps<Deps>({ db })`

**The runtime already does this (`platform`)** (2)

- `vitest.live` → `it('hits the real clock', async () => { await run(op, deps) })`
- `vitest.describeWrapped` → `describe('retry', () => { it('…', async () => { … }) })`

**The concept disappears; write this instead (`not-needed`)** (3)

- `vitest.Vitest` → Nothing to type: `it('name', async (ctx) => { … })`; extra context via `it.extend<{ clock: FakeClock }>({ … })`
- `vitest.addEqualityTesters` → Nothing to register: plain data compares with `expect(a).toEqual(b)`; failures with `expect(r).toEqual({ kind: 'failure', error: new NotFound({ id }) })`
- `vitest.makeMethods` → `const test = it.extend<{ clock: FakeClock }>({ clock: async ({}, use) => { await use(fakeClock()) } })`; then `test('uses clock', async ({ clock }) => { … })`

**Dev tooling does this (`tooling`)** (7)

- `vitest.*` → `import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'`
- `vitest.API` → `import type { TestAPI } from 'vitest'`
- `vitest.beforeAll` → `beforeAll(async () => { server = await start() })`; teardown by returning a function: `beforeAll(async () => { const s = await start(); return async () => { await s.stop() } })`
- `vitest.beforeEach` → `beforeEach(async () => { clock = fakeClock() })`
- `vitest.flakyTest` → `it('eventually passes', { retry: 10, timeout: 30_000 }, async () => { … })`
- `vitest.prop` → `import { fc, it } from '@fast-check/vitest'; it.prop([fc.string()])('round trips', (s) => { expect(decodeText(encodeText(s))).toBe(s) })`; async: `await fc.assert(fc.asyncProperty(fc.string(), async (s) => { … }))`
- `vitest.it` → `import { it } from 'vitest'`

## Use these instead

`@effect/vitest`: a way to write tests as programs that return programs. `it('works', async () => { … })` was, until now, considered enough.

- [`vitest`](https://www.npmjs.com/package/vitest) (MIT): the test runner itself: `describe`, `it`, `expect`, `vi`, hooks, `it.extend`. Fits because: plain async tests, `AbortSignal` in the test context, no wrapper.
- [`fast-check`](https://www.npmjs.com/package/fast-check) (MIT): property-based testing. Fits because: arbitraries are plain objects; works with any async test.
- [`@fast-check/vitest`](https://www.npmjs.com/package/@fast-check/vitest) (MIT): `it.prop` for Vitest. Fits because: property tests with the same shape as `it`.

## Notes and gaps

- Q-C40-05 (new): suite-shared deps helper in `@better-effect/test` (build once per suite or per test, dispose after, over `beforeAll` / `afterAll` or `lazy`); needs a decision on whether `@better-effect/test` is runner-neutral or Vitest-aware. Assumed for now: spell it by hand.
- Q-C40-03 (new): see `utils`: narrowing assertion sugar for `settle` results.
- Existing: Q-P03-04 (timeout vs fakeClock), Q-P03-05 (fakeClock surface incl. stall warning), Q-C09-06 (ambient logger, `fakeLogger`).
- The peer range is `vitest >=5.0.0 <6.0.0`; `vitest@5.1.2` verified with `npm view` on 29 Nov 2026.
- Docs: the "Testing" page shows each of these rows side by side with the upstream spelling.

---
<!-- file: api/packages/vitest/utils.md -->

# packages/vitest/utils → better-effect

Upstream purpose: Assertion helpers for tests, mostly thin wrappers over `node:assert`: failing a test, deep and strict equality, throwing and not throwing (sync and async), instance, truthiness, string containment and matching, plus helpers that assert on upstream's Option, Result and Exit values. Some narrow types.

Module disposition: platform → `node:assert/strict` (`assert.deepStrictEqual`, `assert.throws`, `assert.rejects`, `assert.ok`, …) or Vitest's `expect`; Option → `T or undefined`; Exit → the op's `Result` or `settle` outcome

Package fate: see package summary (`vitest/index`): merged into `@better-effect/test` and Vitest

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `fail` | function | `platform` | `assert.fail('message')` (`node:assert/strict`) or `expect.fail('message')` | Fails the test with a message |
| `deepStrictEqual` | function | `platform` | `assert.deepStrictEqual(actual, expected)` or `expect(actual).toStrictEqual(expected)` | Deep equality with matching prototypes. Same name, same module family |
| `notDeepStrictEqual` | function | `platform` | `assert.notDeepStrictEqual(actual, other)` or `expect(actual).not.toStrictEqual(other)` | The negation |
| `strictEqual` | function | `platform` | `assert.strictEqual(actual, expected)` or `expect(actual).toBe(expected)` | Identity / `Object.is` equality |
| `assertEquals` | function | `platform` | `assert.deepStrictEqual(actual, expected)` or `expect(actual).toEqual(expected)` | Upstream compares with its structural-equality protocol. Our data is plain, so deep equality is the whole story |
| `doesNotThrow` | function | `platform` | `assert.doesNotThrow(() => parse(text))` or `expect(() => parse(text)).not.toThrow()` | Asserts a thunk completes |
| `assertInstanceOf` | function | `platform` | `assert.ok(err instanceof NotFound)` (narrows the type) or `expect(err).toBeInstanceOf(NotFound)` | Instance check. `assert.ok` has an `asserts` signature, so the type narrows afterwards |
| `assertTrue` | function | `platform` | `assert.ok(value)` (asserts truthiness and narrows) | Narrowing truthiness assertion |
| `assertFalse` | function | `platform` | `assert.strictEqual(value, false)` or `expect(value).toBe(false)` | Strict `false` |
| `assertInclude` | function | `platform` | `assert.ok(text?.includes('timeout'))` or `expect(text).toContain('timeout')` | Substring check on a maybe-undefined string |
| `assertMatch` | function | `platform` | `assert.match(text, /timeout/)` or `expect(text).toMatch(/timeout/)` | Regular-expression check |
| `throws` | function | `platform` | `assert.throws(() => parse(text), { name: 'RangeError' })` or `expect(() => parse(text)).toThrow(RangeError)` | Asserts a thunk throws, optionally matching the error |
| `throwsAsync` | function | `platform` | `await assert.rejects(promise, { name: 'RangeError' })` or `await expect(promise).rejects.toThrow(RangeError)` | Async version. Typed failures do not reject: they are `Result` values (see `assertFailure`) |
| `assertNone` | function | `not-needed` | `assert.strictEqual(found, undefined)` or `expect(found).toBeUndefined()` | No `Option`: absence is `undefined` ("optional = T or undefined" convention) |
| `assertDefined` | function | `platform` | `assert.ok(value !== undefined)` (narrows) or `expect(value).toBeDefined()` | Narrowing assertion that a value exists |
| `assertUndefined` | function | `platform` | `assert.strictEqual(value, undefined)` or `expect(value).toBeUndefined()` | Asserts absence |
| `assertSome` | function | `not-needed` | `assert.deepStrictEqual(found, expected)` or `expect(found).toEqual(expected)` | No `Option`, so no `Some` to unwrap: the value is the value |
| `assertSuccess` | function | `package` | `expectOk(await run(op, deps))` from `@better-effect/test` (returns the value); or `assert.deepStrictEqual(await run(op, deps), { kind: 'ok', value: expected })` | Asserts a success `Result`. Optional narrowing sugar (`assertOk(result)` returning the value) is Q-C40-03 |
| `assertFailure` | function | `package` | `expectFailure(await run(op, deps), 'NotFound')` from `@better-effect/test`; or `assert.deepStrictEqual(await run(op, deps), { kind: 'failure', error: new NotFound({ id }) })`; shape only: `expect(r).toMatchObject({ kind: 'failure', error: { name: 'NotFound' } })` | Asserts a typed failure. NamedError failures are plain classes, so deep equality compares tag and fields |
| `assertExitFailure` | function | `not-needed` | `const o = await run(settle(op), deps); expect(o).toMatchObject({ kind: 'failure', error: expected })`; defect: `kind: 'defect'`; cancelled: `kind: 'aborted'` | No `Exit` and no `Cause` tree; `settle` gives the four-way outcome (`ok`, `failure`, `defect`, `aborted`). The call shape of `settle` outside an op body is Q-C40-03 |
| `assertExitSuccess` | function | `not-needed` | `expect(await run(op, deps)).toEqual({ kind: 'ok', value: expected })` | No `Exit`: a success is `{ kind: 'ok', value }` |

## You already have this

**The runtime already does this (`platform`)** (15)

- `utils.fail` → `assert.fail('message')` (`node:assert/strict`) or `expect.fail('message')`
- `utils.deepStrictEqual` → `assert.deepStrictEqual(actual, expected)` or `expect(actual).toStrictEqual(expected)`
- `utils.notDeepStrictEqual` → `assert.notDeepStrictEqual(actual, other)` or `expect(actual).not.toStrictEqual(other)`
- `utils.strictEqual` → `assert.strictEqual(actual, expected)` or `expect(actual).toBe(expected)`
- `utils.assertEquals` → `assert.deepStrictEqual(actual, expected)` or `expect(actual).toEqual(expected)`
- `utils.doesNotThrow` → `assert.doesNotThrow(() => parse(text))` or `expect(() => parse(text)).not.toThrow()`
- `utils.assertInstanceOf` → `assert.ok(err instanceof NotFound)` (narrows the type) or `expect(err).toBeInstanceOf(NotFound)`
- `utils.assertTrue` → `assert.ok(value)` (asserts truthiness and narrows)
- `utils.assertFalse` → `assert.strictEqual(value, false)` or `expect(value).toBe(false)`
- `utils.assertInclude` → `assert.ok(text?.includes('timeout'))` or `expect(text).toContain('timeout')`
- `utils.assertMatch` → `assert.match(text, /timeout/)` or `expect(text).toMatch(/timeout/)`
- `utils.throws` → `assert.throws(() => parse(text), { name: 'RangeError' })` or `expect(() => parse(text)).toThrow(RangeError)`
- `utils.throwsAsync` → `await assert.rejects(promise, { name: 'RangeError' })` or `await expect(promise).rejects.toThrow(RangeError)`
- `utils.assertDefined` → `assert.ok(value !== undefined)` (narrows) or `expect(value).toBeDefined()`
- `utils.assertUndefined` → `assert.strictEqual(value, undefined)` or `expect(value).toBeUndefined()`

**The concept disappears; write this instead (`not-needed`)** (4)

- `utils.assertNone` → `assert.strictEqual(found, undefined)` or `expect(found).toBeUndefined()`
- `utils.assertSome` → `assert.deepStrictEqual(found, expected)` or `expect(found).toEqual(expected)`
- `utils.assertExitFailure` → `const o = await run(settle(op), deps); expect(o).toMatchObject({ kind: 'failure', error: expected })`; defect: `kind: 'defect'`; cancelled: `kind: 'aborted'`
- `utils.assertExitSuccess` → `expect(await run(op, deps)).toEqual({ kind: 'ok', value: expected })`

**Provided by another `@better-effect/*` package** (`package`, 2)

- `utils.assertSuccess` → `expectOk(await run(op, deps))` from `@better-effect/test` (returns the value); or `assert.deepStrictEqual(await run(op, deps), { kind: 'ok', value: expected })`
- `utils.assertFailure` → `expectFailure(await run(op, deps), 'NotFound')` from `@better-effect/test`; or `assert.deepStrictEqual(await run(op, deps), { kind: 'failure', error: new NotFound({ id }) })`; shape only: `expect(r).toMatchObject({ kind: 'failure', error: { name: 'NotFound' } })`

## Use these instead

`vitest/utils`: twenty-one ways to say `assert`, six of which exist because `Option` and `Exit` needed unwrapping.

Nothing to install: `node:assert/strict` and Vitest's `expect`. Optional:
- [`vitest`](https://www.npmjs.com/package/vitest) (MIT): the test runner itself: `describe`, `it`, `expect`, `vi`, hooks, `it.extend`. Fits because: plain async tests, `AbortSignal` in the test context, no wrapper.
- [`@vitest/expect`](https://www.npmjs.com/package/@vitest/expect) (MIT): the assertion engine under Vitest's `expect`. Fits because: use only if you need `expect` outside Vitest.

## Notes and gaps

- Q-C40-03 (new): should `@better-effect/test` ship narrowing assertion sugar for `run` / `settle` results (`assertOk(result)` returns the value, `assertFailed(result)` returns the error, `assertDefect`, `assertAborted`), or do tests use `expect(...).toMatchObject` only? Assumed for now: no helper. Related: how a test calls `settle` outside an op body (a `settle(op, deps)` convenience, or `run(settle(op), deps)`).
- The `Result` shape used in snippets is `{ ok: true, value } or { ok: false, error }` as in the Result page; `settle` outcomes use `kind`.
