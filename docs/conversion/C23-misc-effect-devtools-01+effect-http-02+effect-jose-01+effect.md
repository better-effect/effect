# Conversion bundle C23-misc-effect-devtools-01+effect-http-02+effect-jose-01+effect (devtools, http part 2, jose, net (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/devtools/DevTools.md -->

# packages/effect/devtools/DevTools → better-effect

Upstream purpose: Three layers that switch on upstream's devtools integration: they replace the current tracer with one that mirrors every span to a devtools server over a socket, either an existing socket, a WebSocket to a given URL, or a WebSocket built from the global constructor (default `ws://localhost:34437`).

Module disposition: tooling → an OTLP exporter registered in a dev-only `instrumentation.ts`, pointed at any OpenTelemetry viewer; `withSpan('loadUser', op)` from `@better-effect/opentelemetry` produces the spans

Package fate: see package summary (`devtools/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerSocket` | const | `tooling` | `new NodeSDK({ traceExporter: new OTLPTraceExporter({ url: 'http://localhost:4318/v1/traces' }) }).start()` in `instrumentation.ts`, run with `node --import ./instrumentation.ts app.ts` | The transport is HTTP POST, so there is no socket to hand over. `NodeSDK` from `@opentelemetry/sdk-node`, exporter from `@opentelemetry/exporter-trace-otlp-http` |
| `layerWebSocket` | const | `tooling` | In a browser: `trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))] }))` | `TracerProvider` from `@opentelemetry/sdk-trace`. The viewer must allow the page's origin (CORS) |
| `layer` | const | `tooling` | `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 node --import ./instrumentation.ts app.ts` | The default endpoint comes from the standard environment variable instead of a hard-coded port. No layers (CC-08); telemetry setup is one dev-only file loaded with `--import` |

## You already have this

A private protocol, a private socket and a private viewer, so that spans can be looked at. OpenTelemetry already agreed on all three.

**Tooling, not runtime** (`tooling`, 3)

- `DevTools.layerSocket` → `new NodeSDK({ traceExporter: new OTLPTraceExporter({ url: 'http://localhost:4318/v1/traces' }) }).start()` in `instrumentation.ts`, run with `node --import ./instrumentation.ts app.ts`
- `DevTools.layerWebSocket` → In a browser: `trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))] }))`
- `DevTools.layer` → `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 node --import ./instrumentation.ts app.ts`

## Use these instead

`DevTools.layer`: a layer that installs a tracer that talks to a server that draws your spans. An OTLP exporter does that with one constructor.

- Nothing to install: the debugger: an `Op` is an async function, so breakpoints, async stack traces and the Node inspector work unchanged (QG-02, QS-02)
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): one-call OpenTelemetry setup for Node. Fits because: reads the standard `OTEL_*` variables; ops need no change because `withSpan` only calls `@opentelemetry/api`.
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): sends spans to any OTLP endpoint over HTTP. Fits because: every viewer (Jaeger, Grafana Tempo, the OTel Collector, vendor backends) accepts it.
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): tracer provider for browsers. Fits because: same exporter and API as on the server.

## Notes and gaps

- Suggested docs section: "Looking at spans locally" inside the page "Observability with OpenTelemetry", naming upstream's DevTools and showing the three lines above next to a local viewer.
- Nothing in `@better-effect/opentelemetry` changes: `withSpan('loadUser', op)` emits through the globally registered provider (CC-06 Observability, DL-03). Without a registered provider the calls are no-ops, which is the production-safe default.
- Upstream's editor extension is the consumer of this protocol. better-effect has no extension and none is proposed here; whether `@better-effect/lint` or another package should ever ship editor tooling is outside this batch (see `devtools/index`).

---
<!-- file: api/packages/effect/devtools/DevToolsClient.md -->

# packages/effect/devtools/DevToolsClient → better-effect

Upstream purpose: The client half of the devtools protocol: a service with one fire-and-forget method that queues span and span-event messages; a constructor that connects over the current socket, speaks newline-delimited JSON, pings every few seconds, reconnects every second while not closing, answers metric-snapshot requests and flushes a final snapshot on shutdown; and a tracer wrapper that forwards span start, events and end to that client.

Module disposition: tooling → `BatchSpanProcessor` + `OTLPTraceExporter` from the OpenTelemetry SDK; a custom sink is a `SpanProcessor` or `SpanExporter` object

Package fate: see package summary (`devtools/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DevToolsClient` | class | `tooling` | `SpanExporter` from `@opentelemetry/sdk-trace`: `const sink: SpanExporter = { export: (spans, done) => { send(spans); done({ code: ExportResultCode.SUCCESS }) }, shutdown: async () => {} }` | A plain object that satisfies an interface. No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `tooling` | `const processor = new BatchSpanProcessor(new OTLPTraceExporter(), { scheduledDelayMillis: 500 })` | Queue, batching, retry with backoff and timeout are options of the processor and exporter. No heartbeat: each export is one HTTP request |
| `layer` | const | `not-needed` | Nothing to write: pass the processor to the provider, `new NodeSDK({ spanProcessors: [processor] })` | No layers (CC-08); telemetry setup is one dev-only file loaded with `--import` |
| `makeTracer` | const | `tooling` | `const mirror: SpanProcessor = { onStart: (span) => send('start', span), onEnd: (span) => send('end', span), forceFlush: async () => {}, shutdown: async () => {} }` | Upstream wraps the tracer and patches each span's `event` and `end`; the SDK gives you the two hooks directly. `onEnd` receives a `ReadableSpan` including its events |
| `layerTracer` | const | `tooling` | `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())] }).start()`; on exit `await sdk.shutdown()` | `shutdown()` flushes what is queued, which covers upstream's finalizer. Call it from the `runMain` teardown in the process-main recipe (`airlocks/main.ts`) |

## You already have this

Queueing, batching, reconnecting and flushing telemetry on shutdown: the exact job description of `BatchSpanProcessor`.

**The concept is gone; write this instead** (`not-needed`, 1)

- `DevToolsClient.layer` → Nothing to write: pass the processor to the provider, `new NodeSDK({ spanProcessors: [processor] })`

**Tooling, not runtime** (`tooling`, 4)

- `DevToolsClient.DevToolsClient` → `SpanExporter` from `@opentelemetry/sdk-trace`: `const sink: SpanExporter = { export: (spans, done) => { send(spans); done({ code: ExportResultCode.SUCCESS }) }, shutdown: async () => {} }`
- `DevToolsClient.make` → `const processor = new BatchSpanProcessor(new OTLPTraceExporter(), { scheduledDelayMillis: 500 })`
- `DevToolsClient.makeTracer` → `const mirror: SpanProcessor = { onStart: (span) => send('start', span), onEnd: (span) => send('end', span), forceFlush: async () => {}, shutdown: async () => {} }`
- `DevToolsClient.layerTracer` → `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())] }).start()`; on exit `await sdk.shutdown()`

## Use these instead

`DevToolsClient.sendUnsafe`: unsafe because it never fails, never waits and may drop data. Telemetry people call that an exporter.

- Nothing to install: nothing here is built in; the OpenTelemetry SDK is the dev dependency
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): `BatchSpanProcessor`, `SimpleSpanProcessor`, `ConsoleSpanExporter`, the `SpanProcessor` and `SpanExporter` interfaces. Fits because: plain objects and classes, no ambient state beyond the registered provider.
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): OTLP/HTTP span exporter. Fits because: runs on Node, Bun, Deno and in browsers through `fetch`-style transports.
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): `MeterProvider` and `PeriodicExportingMetricReader` for the metric side. Fits because: push on an interval replaces upstream's request-a-snapshot message.

## Notes and gaps

- Quickest possible local view, no viewer at all: `new NodeSDK({ traceExporter: new ConsoleSpanExporter() }).start()` prints each finished span.
- Upstream sends a span twice (at start and at end) so the viewer can show running spans. OTLP exports finished spans only. If seeing in-flight spans matters, a `SpanProcessor.onStart` hook that logs or forwards is the equivalent; it is a ten-line app-side object, not a better-effect API.
- The metric snapshot upstream pushes on request and on shutdown maps to `PeriodicExportingMetricReader` (interval) plus `await meterProvider.shutdown()` (final flush).

---
<!-- file: api/packages/effect/devtools/DevToolsSchema.md -->

# packages/effect/devtools/DevToolsSchema → better-effect

Upstream purpose: Schemas and types for the devtools wire protocol: span status (started or ended), spans with their parent chain, span events, external parent contexts, heartbeat messages, a metrics request, five metric snapshot shapes (counter, frequency, gauge, histogram, summary) with labels, and the unions of messages each side may send.

Module disposition: standard → OTLP (the OpenTelemetry Protocol) on the wire; `ReadableSpan` and `ResourceMetrics` from the OpenTelemetry SDK in memory

Package fate: see package summary (`devtools/index`)

## Exports (42)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SpanStatusStarted` | const | `standard` | A span seen in `SpanProcessor.onStart(span)`: `span.startTime` is set and `span.ended === false` | Start time is an `HrTime` tuple `[seconds, nanos]`; upstream uses a bigint of nanoseconds |
| `SpanStatusStarted` | type | `standard` | A span seen in `SpanProcessor.onStart(span)`: `span.startTime` is set and `span.ended === false` | Start time is an `HrTime` tuple `[seconds, nanos]`; upstream uses a bigint of nanoseconds |
| `SpanStatusEnded` | const | `standard` | A `ReadableSpan` seen in `onEnd(span)`: `span.startTime`, `span.endTime`, `span.duration`, `span.status` | `span.status.code` is `SpanStatusCode.OK \| ERROR \| UNSET`. The wire format is OTLP, owned by the OpenTelemetry project; you never validate it by hand because the exporter writes it |
| `SpanStatusEnded` | type | `standard` | A `ReadableSpan` seen in `onEnd(span)`: `span.startTime`, `span.endTime`, `span.duration`, `span.status` | `span.status.code` is `SpanStatusCode.OK \| ERROR \| UNSET`. The wire format is OTLP, owned by the OpenTelemetry project; you never validate it by hand because the exporter writes it |
| `SpanStatus` | const | `standard` | `span.ended ? { start: span.startTime, end: span.endTime } : { start: span.startTime }` | A boolean and two fields instead of a two-member union |
| `SpanStatus` | type | `standard` | `span.ended ? { start: span.startTime, end: span.endTime } : { start: span.startTime }` | A boolean and two fields instead of a two-member union |
| `ExternalSpan` | interface | `standard` | `SpanContext` from `@opentelemetry/api`: `{ traceId, spanId, traceFlags, isRemote: true }` | Same mapping as core `Tracer.ExternalSpan`. `traceFlags & TraceFlags.SAMPLED` is upstream's `sampled` |
| `ExternalSpan` | const | `standard` | `SpanContext` from `@opentelemetry/api`: `{ traceId, spanId, traceFlags, isRemote: true }` | Same mapping as core `Tracer.ExternalSpan`. `traceFlags & TraceFlags.SAMPLED` is upstream's `sampled` |
| `Span` | interface | `standard` | `ReadableSpan` from `@opentelemetry/sdk-trace`: `name`, `spanContext()`, `parentSpanContext`, `attributes`, `events`, `status`, `startTime`, `endTime` | Attributes are a plain record, not a `Map`. The parent is a context (ids), not a nested span object |
| `Span` | const | `standard` | `ReadableSpan` from `@opentelemetry/sdk-trace`: `name`, `spanContext()`, `parentSpanContext`, `attributes`, `events`, `status`, `startTime`, `endTime` | Attributes are a plain record, not a `Map`. The parent is a context (ids), not a nested span object |
| `SpanEvent` | const | `standard` | `span.addEvent('cache.miss', { key })` to write; `TimedEvent` (`{ name, time, attributes }`) in `readableSpan.events` to read | Events travel inside their span in OTLP, not as separate messages |
| `SpanEvent` | type | `standard` | `span.addEvent('cache.miss', { key })` to write; `TimedEvent` (`{ name, time, attributes }`) in `readableSpan.events` to read | Events travel inside their span in OTLP, not as separate messages |
| `ParentSpan` | type | `standard` | `readableSpan.parentSpanContext` (`SpanContext \| undefined`) | One shape for local and remote parents; `isRemote` tells them apart |
| `ParentSpan` | const | `standard` | `readableSpan.parentSpanContext` (`SpanContext \| undefined`) | One shape for local and remote parents; `isRemote` tells them apart |
| `Ping` | const | `not-needed` | Nothing to send: an OTLP export is a self-contained `POST /v1/traces` | No long-lived connection, so no heartbeat |
| `Ping` | type | `not-needed` | Nothing to send: an OTLP export is a self-contained `POST /v1/traces` | No long-lived connection, so no heartbeat |
| `Pong` | const | `not-needed` | Nothing to receive: the HTTP status of the export is the acknowledgement | A 2xx answers what `Pong` answered |
| `Pong` | type | `not-needed` | Nothing to receive: the HTTP status of the export is the acknowledgement | A 2xx answers what `Pong` answered |
| `MetricsRequest` | const | `not-needed` | `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 5000 })` | Metrics are pushed on an interval; a pull-style backend scrapes instead. Either way the app is not asked over a socket |
| `MetricsRequest` | type | `not-needed` | `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 5000 })` | Metrics are pushed on an interval; a pull-style backend scrapes instead. Either way the app is not asked over a socket |
| `MetricLabel` | const | `standard` | `Attributes` from `@opentelemetry/api`: `counter.add(1, { route: '/users', method: 'GET' })` | A record, not an array of key/value pairs |
| `MetricLabel` | type | `standard` | `Attributes` from `@opentelemetry/api`: `counter.add(1, { route: '/users', method: 'GET' })` | A record, not an array of key/value pairs |
| `Counter` | const | `standard` | `meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')`; exported as a `DataPointType.SUM` data point | Same split as core `Metric.Counter`: OTel separates increment-only from up/down |
| `Counter` | type | `standard` | `meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')`; exported as a `DataPointType.SUM` data point | Same split as core `Metric.Counter`: OTel separates increment-only from up/down |
| `Frequency` | const | `standard` | `meter.createCounter('events.seen').add(1, { kind })`; exported as one sum data point per attribute value | A frequency table is a counter with one attribute (same as core `Metric.Frequency`) |
| `Frequency` | type | `standard` | `meter.createCounter('events.seen').add(1, { kind })`; exported as one sum data point per attribute value | A frequency table is a counter with one attribute (same as core `Metric.Frequency`) |
| `Gauge` | const | `standard` | `meter.createGauge('pool.size').record(n)` or `meter.createObservableGauge('heap.used')`; exported as `DataPointType.GAUGE` | Same as core `Metric.Gauge` |
| `Gauge` | type | `standard` | `meter.createGauge('pool.size').record(n)` or `meter.createObservableGauge('heap.used')`; exported as `DataPointType.GAUGE` | Same as core `Metric.Gauge` |
| `Histogram` | const | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' }).record(ms)`; exported as `DataPointType.HISTOGRAM` with `buckets`, `count`, `sum`, `min`, `max` | Bucket boundaries come from SDK views or the instrument's `advice` |
| `Histogram` | type | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' }).record(ms)`; exported as `DataPointType.HISTOGRAM` with `buckets`, `count`, `sum`, `min`, `max` | Bucket boundaries come from SDK views or the instrument's `advice` |
| `Summary` | const | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend from buckets | The OTel API has no client-side summary instrument (same as core `Metric.Summary`) |
| `Summary` | type | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend from buckets | The OTel API has no client-side summary instrument (same as core `Metric.Summary`) |
| `Metric` | const | `standard` | `MetricData` from `@opentelemetry/sdk-metrics`: `{ descriptor: { name, description, unit }, dataPointType, dataPoints }` | A discriminated union on `dataPointType` |
| `Metric` | type | `standard` | `MetricData` from `@opentelemetry/sdk-metrics`: `{ descriptor: { name, description, unit }, dataPointType, dataPoints }` | A discriminated union on `dataPointType` |
| `MetricsSnapshot` | const | `standard` | `const { resourceMetrics } = await reader.collect()` (`ResourceMetrics`: scopes → metrics → data points) | Same as core `Metric.snapshotUnsafe`. The exporter sends it as `POST /v1/metrics` |
| `MetricsSnapshot` | type | `standard` | `const { resourceMetrics } = await reader.collect()` (`ResourceMetrics`: scopes → metrics → data points) | Same as core `Metric.snapshotUnsafe`. The exporter sends it as `POST /v1/metrics` |
| `Request` | const | `standard` | The OTLP request bodies: `{ resourceSpans: [...] }` to `/v1/traces` and `{ resourceMetrics: [...] }` to `/v1/metrics` | Two endpoints instead of one tagged union of messages. The wire format is OTLP, owned by the OpenTelemetry project; you never validate it by hand because the exporter writes it |
| `Request` | type | `standard` | The OTLP request bodies: `{ resourceSpans: [...] }` to `/v1/traces` and `{ resourceMetrics: [...] }` to `/v1/metrics` | Two endpoints instead of one tagged union of messages. The wire format is OTLP, owned by the OpenTelemetry project; you never validate it by hand because the exporter writes it |
| `Request` | namespace | `not-needed` | Nothing to write: there is no ping variant to exclude from a union | The namespace holds a helper type that removes the heartbeat member. Namespaces are also not erasable syntax (C-09) |
| `Response` | const | `standard` | The HTTP response of the export: status 200 with an optional `{ partialSuccess: { rejectedSpans, errorMessage } }` body | The viewer never sends requests back to the app |
| `Response` | type | `standard` | The HTTP response of the export: status 200 with an optional `{ partialSuccess: { rejectedSpans, errorMessage } }` body | The viewer never sends requests back to the app |
| `Response` | namespace | `not-needed` | Nothing to write: there is no pong variant to exclude | Same as `Request` (namespace) |

## You already have this

Forty-two exports to describe a span, an event and five kinds of metric. The OpenTelemetry data model describes the same things and other people maintain it.

**Covered by an open standard** (`standard`, 34)

- `DevToolsSchema.SpanStatusStarted` → A span seen in `SpanProcessor.onStart(span)`: `span.startTime` is set and `span.ended === false`
- `DevToolsSchema.SpanStatusStarted` (type) → A span seen in `SpanProcessor.onStart(span)`: `span.startTime` is set and `span.ended === false`
- `DevToolsSchema.SpanStatusEnded` → A `ReadableSpan` seen in `onEnd(span)`: `span.startTime`, `span.endTime`, `span.duration`, `span.status`
- `DevToolsSchema.SpanStatusEnded` (type) → A `ReadableSpan` seen in `onEnd(span)`: `span.startTime`, `span.endTime`, `span.duration`, `span.status`
- `DevToolsSchema.SpanStatus` → `span.ended ? { start: span.startTime, end: span.endTime } : { start: span.startTime }`
- `DevToolsSchema.SpanStatus` (type) → `span.ended ? { start: span.startTime, end: span.endTime } : { start: span.startTime }`
- `DevToolsSchema.ExternalSpan` (interface) → `SpanContext` from `@opentelemetry/api`: `{ traceId, spanId, traceFlags, isRemote: true }`
- `DevToolsSchema.ExternalSpan` → `SpanContext` from `@opentelemetry/api`: `{ traceId, spanId, traceFlags, isRemote: true }`
- `DevToolsSchema.Span` (interface) → `ReadableSpan` from `@opentelemetry/sdk-trace`: `name`, `spanContext()`, `parentSpanContext`, `attributes`, `events`, `status`, `startTime`, `endTime`
- `DevToolsSchema.Span` → `ReadableSpan` from `@opentelemetry/sdk-trace`: `name`, `spanContext()`, `parentSpanContext`, `attributes`, `events`, `status`, `startTime`, `endTime`
- `DevToolsSchema.SpanEvent` → `span.addEvent('cache.miss', { key })` to write; `TimedEvent` (`{ name, time, attributes }`) in `readableSpan.events` to read
- `DevToolsSchema.SpanEvent` (type) → `span.addEvent('cache.miss', { key })` to write; `TimedEvent` (`{ name, time, attributes }`) in `readableSpan.events` to read
- `DevToolsSchema.ParentSpan` (type) → `readableSpan.parentSpanContext` (`SpanContext | undefined`)
- `DevToolsSchema.ParentSpan` → `readableSpan.parentSpanContext` (`SpanContext | undefined`)
- `DevToolsSchema.MetricLabel` → `Attributes` from `@opentelemetry/api`: `counter.add(1, { route: '/users', method: 'GET' })`
- `DevToolsSchema.MetricLabel` (type) → `Attributes` from `@opentelemetry/api`: `counter.add(1, { route: '/users', method: 'GET' })`
- `DevToolsSchema.Counter` → `meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')`; exported as a `DataPointType.SUM` data point
- `DevToolsSchema.Counter` (type) → `meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')`; exported as a `DataPointType.SUM` data point
- `DevToolsSchema.Frequency` → `meter.createCounter('events.seen').add(1, { kind })`; exported as one sum data point per attribute value
- `DevToolsSchema.Frequency` (type) → `meter.createCounter('events.seen').add(1, { kind })`; exported as one sum data point per attribute value
- `DevToolsSchema.Gauge` → `meter.createGauge('pool.size').record(n)` or `meter.createObservableGauge('heap.used')`; exported as `DataPointType.GAUGE`
- `DevToolsSchema.Gauge` (type) → `meter.createGauge('pool.size').record(n)` or `meter.createObservableGauge('heap.used')`; exported as `DataPointType.GAUGE`
- `DevToolsSchema.Histogram` → `meter.createHistogram('http.duration', { unit: 'ms' }).record(ms)`; exported as `DataPointType.HISTOGRAM` with `buckets`, `count`, `sum`, `min`, `max`
- `DevToolsSchema.Histogram` (type) → `meter.createHistogram('http.duration', { unit: 'ms' }).record(ms)`; exported as `DataPointType.HISTOGRAM` with `buckets`, `count`, `sum`, `min`, `max`
- `DevToolsSchema.Summary` → `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend from buckets
- `DevToolsSchema.Summary` (type) → `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend from buckets
- `DevToolsSchema.Metric` → `MetricData` from `@opentelemetry/sdk-metrics`: `{ descriptor: { name, description, unit }, dataPointType, dataPoints }`
- `DevToolsSchema.Metric` (type) → `MetricData` from `@opentelemetry/sdk-metrics`: `{ descriptor: { name, description, unit }, dataPointType, dataPoints }`
- `DevToolsSchema.MetricsSnapshot` → `const { resourceMetrics } = await reader.collect()` (`ResourceMetrics`: scopes → metrics → data points)
- `DevToolsSchema.MetricsSnapshot` (type) → `const { resourceMetrics } = await reader.collect()` (`ResourceMetrics`: scopes → metrics → data points)
- `DevToolsSchema.Request` → The OTLP request bodies: `{ resourceSpans: [...] }` to `/v1/traces` and `{ resourceMetrics: [...] }` to `/v1/metrics`
- `DevToolsSchema.Request` (type) → The OTLP request bodies: `{ resourceSpans: [...] }` to `/v1/traces` and `{ resourceMetrics: [...] }` to `/v1/metrics`
- `DevToolsSchema.Response` → The HTTP response of the export: status 200 with an optional `{ partialSuccess: { rejectedSpans, errorMessage } }` body
- `DevToolsSchema.Response` (type) → The HTTP response of the export: status 200 with an optional `{ partialSuccess: { rejectedSpans, errorMessage } }` body

**The concept is gone; write this instead** (`not-needed`, 8)

- `DevToolsSchema.Ping` → Nothing to send: an OTLP export is a self-contained `POST /v1/traces`
- `DevToolsSchema.Ping` (type) → Nothing to send: an OTLP export is a self-contained `POST /v1/traces`
- `DevToolsSchema.Pong` → Nothing to receive: the HTTP status of the export is the acknowledgement
- `DevToolsSchema.Pong` (type) → Nothing to receive: the HTTP status of the export is the acknowledgement
- `DevToolsSchema.MetricsRequest` → `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 5000 })`
- `DevToolsSchema.MetricsRequest` (type) → `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 5000 })`
- `DevToolsSchema.Request` (namespace) → Nothing to write: there is no ping variant to exclude from a union
- `DevToolsSchema.Response` (namespace) → Nothing to write: there is no pong variant to exclude

## Use these instead

`DevToolsSchema.Pong`: a schema for the absence of information. HTTP has had status codes for that since 1991.

- Nothing to install: nothing to validate by hand; the exporter owns serialization
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): the in-memory span model (`ReadableSpan`, `TimedEvent`). Fits because: the types a custom processor or exporter receives.
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): the in-memory metric model (`ResourceMetrics`, `MetricData`, `DataPointType`). Fits because: what `reader.collect()` returns.
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `SpanContext`, `Attributes`, `SpanStatusCode`. Fits because: the only OpenTelemetry package application code imports.

## Notes and gaps

- Every schema here exists as a const and as a type; both get the same row because neither has a hand-written counterpart: the OpenTelemetry SDK types are the model and the OTLP exporter is the codec.
- Timestamps: upstream uses bigint nanoseconds; the OTel JS SDK uses `HrTime` (`[seconds, nanoseconds]`). Convert with `hrTimeToMilliseconds` from `@opentelemetry/core` when a custom sink needs numbers. better-effect's own convention (durations in ms, timestamps as `Date`) applies to better-effect APIs, not to third-party telemetry types.
- If someone needs to validate OTLP JSON they receive (writing a viewer), that is a Standard Schema validator over the OTLP JSON shape with `decode(schema)(body)` from `@better-effect/schema`; better-effect does not ship OTLP schemas.

---
<!-- file: api/packages/effect/devtools/DevToolsServer.md -->

# packages/effect/devtools/DevToolsServer → better-effect

Upstream purpose: The server half of the devtools protocol, for people who build a viewer: it accepts socket connections, decodes newline-delimited JSON requests, answers pings itself, and hands each connected client to a callback as a queue of incoming messages plus a `send` function.

Module disposition: tooling → an existing OTLP receiver (Jaeger, Grafana, the OpenTelemetry Collector); a home-made viewer is one `POST /v1/traces` route

Package fate: see package summary (`devtools/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Client` | interface | `tooling` | The request of an OTLP export: `const { resourceSpans } = await c.req.json()` inside `app.post('/v1/traces', …)` | There is no per-client session, queue or `send`: each export is one request, and the viewer has nothing to send back |
| `run` | const | `tooling` | `docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger` and open `http://localhost:16686`; home-made: `app.post('/v1/traces', async (c) => { store(await c.req.json()); return c.json({}) })` | A receiver is a web server. With Hono behind the Hono recipe (`airlocks/hono.ts`) the handler body can be an op |

## You already have this

For everyone who wanted to write their own trace viewer before lunch. The rest of us start a container.

**Tooling, not runtime** (`tooling`, 2)

- `DevToolsServer.Client` (interface) → The request of an OTLP export: `const { resourceSpans } = await c.req.json()` inside `app.post('/v1/traces', …)`
- `DevToolsServer.run` → `docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger` and open `http://localhost:16686`; home-made: `app.post('/v1/traces', async (c) => { store(await c.req.json()); return c.json({}) })`

## Use these instead

`DevToolsServer.run`: a socket server whose whole protocol is "here are some spans". So is `POST /v1/traces`.

- Nothing to install: `fetch`-style request handlers (`Request` in, `Response` out) are enough to receive OTLP/HTTP JSON
- [hono](https://www.npmjs.com/package/hono): a small web framework to receive OTLP/HTTP JSON in a custom viewer. Fits because: Web-standard `Request`/`Response`, runs everywhere, already the code-first HTTP pick behind the Hono recipe (`airlocks/hono.ts`) (C21).
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): the sender that pairs with any such receiver. Fits because: set `url` to the receiver and it works.

## Notes and gaps

- Local viewers are not npm packages and are named only as examples of OTLP receivers: Jaeger, Grafana (Tempo), the OpenTelemetry Collector with its debug exporter. Any of them replaces this module.
- OTLP/HTTP accepts JSON and protobuf. `@opentelemetry/exporter-trace-otlp-http` sends JSON, which a home-made receiver can read with `await request.json()`.

---
<!-- file: api/packages/effect/devtools/index.md -->

# packages/effect/devtools/index → better-effect

Upstream purpose: Barrel of the `effect/devtools` subpath: re-exports the four devtools modules (layers, client, wire schemas, server) as namespaces.

Module disposition: tooling → OpenTelemetry SDK setup in a dev-only file plus any OTLP viewer; no `@better-effect/devtools` package

Package fate: not needed (the `effect/devtools` subpath of the `effect` package). It exists because a fiber runtime hides execution from the debugger and from standard tooling, so upstream built its own tracer mirror, protocol and viewer. An `Op` is an async function (DL-01): the Node/Chrome debugger and async stack traces work as they are (QG-02), and spans from `withSpan` go through `@opentelemetry/api` (DL-03, CC-06) to any OTLP viewer. No `@better-effect/devtools` package and no editor extension are planned; dev-time telemetry setup is documented in "Observability with OpenTelemetry"

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DevTools` | namespace-re-export | `tooling` | `new NodeSDK({ traceExporter: new OTLPTraceExporter() }).start()` in `instrumentation.ts` | See `devtools/DevTools` |
| `DevToolsClient` | namespace-re-export | `tooling` | `new BatchSpanProcessor(new OTLPTraceExporter())` | See `devtools/DevToolsClient` |
| `DevToolsSchema` | namespace-re-export | `standard` | OTLP on the wire; `ReadableSpan` / `ResourceMetrics` in memory | See `devtools/DevToolsSchema` |
| `DevToolsServer` | namespace-re-export | `tooling` | `docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger`, or one `POST /v1/traces` route | See `devtools/DevToolsServer` |

## You already have this

A whole subpath whose purpose is to make running code visible again. Not hiding it in the first place turned out cheaper.

**Covered by an open standard** (`standard`, 1)

- `index.DevToolsSchema` → OTLP on the wire; `ReadableSpan` / `ResourceMetrics` in memory

**Tooling, not runtime** (`tooling`, 3)

- `index.DevTools` → `new NodeSDK({ traceExporter: new OTLPTraceExporter() }).start()` in `instrumentation.ts`
- `index.DevToolsClient` → `new BatchSpanProcessor(new OTLPTraceExporter())`
- `index.DevToolsServer` → `docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger`, or one `POST /v1/traces` route

## Use these instead

`effect/devtools`: tooling to inspect a runtime that exists to run your functions. Run the functions directly and the debugger you already have is the devtools.

- Nothing to install: `node --inspect app.ts` and the browser DevTools; async stack traces show the user functions in order (QS-02)
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): OpenTelemetry setup for Node in one object. Fits because: standard `OTEL_*` environment variables, no better-effect-specific wiring.
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): OTLP/HTTP span exporter. Fits because: one protocol for the local viewer and for production.
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): `ConsoleSpanExporter` for a zero-infrastructure look at spans. Fits because: prints finished spans to stdout.

## Notes and gaps

- Package fate recorded on this row: not needed, mapped to tooling. All 56 exports of the five devtools modules have their own rows.
- Docs: no page vanishes. The "Observability with OpenTelemetry" page gets a section titled "Local trace viewer (upstream: DevTools)" showing the upstream layer next to the three-line SDK setup.
- R2 theme F-04/F-05 (debuggability) is the reason this package is not needed rather than re-implemented: native stacks and breakpoints are a design property of better-effect, not a feature to add.

---
<!-- file: api/packages/effect/http/ProblemDetails.md -->

# packages/effect/http/ProblemDetails → better-effect

Upstream purpose: RFC 9457 problem details as data: the media type and the blank type URI as constants, the decoded and encoded object shapes, a deliberately lenient codec that drops wrongly typed standard members instead of failing (and defaults a missing `type`), two helpers for building such lenient members, and a function that renders a problem as an `application/problem+json` server response.

Module disposition: standard → RFC 9457 as a plain object type, sent with `Response.json(problem, { status, headers: { 'content-type': 'application/problem+json' } })` and read with a Standard Schema validator through `decode` from `@better-effect/schema` (ST-25 Problem Details)

Package fate: see package summary (`http/index`, batch C22): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `contentType` | const | `standard` | `'application/problem+json'` | A string literal from RFC 9457; write it where you set the header |
| `blankType` | const | `standard` | `'about:blank'` | The RFC's default `type`: the problem carries no more meaning than its status code |
| `ProblemDetails` | interface | `standard` | `type Problem = { type: string; status?: number; title?: string; detail?: string; instance?: string; [extension: string]: unknown }` | App-owned type today. If the HTTP recipes ship a problem responder, they export it (Q-C21-03) |
| `ProblemDetailsEncoded` | interface | `standard` | `type ProblemJson = Omit<Problem, 'type'> & { type?: string }` | On the wire `type` may be absent and means `about:blank` |
| `optionalMember` | const | `package` | `z.catch(z.optional(z.string()), undefined)` (valibot spelling; any Standard Schema validator with a fallback works) | Lenient on purpose: RFC 9457 tells consumers to ignore members of the wrong type rather than reject the document |
| `fixedMember` | const | `package` | `z.catch(z.prefault(z.literal('out-of-credit'), 'out-of-credit'), 'out-of-credit')` | A discriminator that decodes to its constant even when missing or wrong; useful when a union of problems is told apart by another field |
| `Schema` | const | `package` | `const Problem = z.looseObject({ type: z.catch(z.prefault(z.string(), 'about:blank'), 'about:blank'), status: lenient(z.number()), title: lenient(z.string()), detail: lenient(z.string()), instance: lenient(z.string()) })` with `const lenient = <S extends z.ZodMiniType>(s: S) => z.catch(z.optional(s), undefined)`; then `const problem = await use(decode(Problem)(await res.json()))` | `looseObject` keeps extension members. `decode` is curried and returns an op failing with `ParseError` (`@better-effect/schema`); with this schema it only fails when the body is not an object |
| `toResponse` | const | `platform` | `Response.json(problem, { status: problem.status ?? 500, headers: { 'content-type': 'application/problem+json' } })` | `Response.json` sets `application/json` unless you pass the header. Whether the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) wrap this as a helper or a `failures` option is already open as Q-C21-03 |

## You already have this

A JSON object with five optional fields and a media type. It took a codec with fallbacks to make it feel like a framework feature.

**Already in the language or runtime** (`platform`, 1)

- `ProblemDetails.toResponse` → `Response.json(problem, { status: problem.status ?? 500, headers: { 'content-type': 'application/problem+json' } })`

**Covered by an open standard** (`standard`, 4)

- `ProblemDetails.contentType` → `'application/problem+json'`
- `ProblemDetails.blankType` → `'about:blank'`
- `ProblemDetails.ProblemDetails` (interface) → `type Problem = { type: string; status?: number; title?: string; detail?: string; instance?: string; [extension: string]: unknown }`
- `ProblemDetails.ProblemDetailsEncoded` (interface) → `type ProblemJson = Omit<Problem, 'type'> & { type?: string }`

**Provided or proposed by better-effect, or still open** (3)

- `ProblemDetails.optionalMember` → `z.catch(z.optional(z.string()), undefined)` (valibot spelling; any Standard Schema validator with a fallback works) (`package`)
- `ProblemDetails.fixedMember` → `z.catch(z.prefault(z.literal('out-of-credit'), 'out-of-credit'), 'out-of-credit')` (`package`)
- `ProblemDetails.Schema` → `const Problem = z.looseObject({ type: z.catch(z.prefault(z.string(), 'about:blank'), 'about:blank'), status: lenient(z.number()), title: lenient(z.string()), detail: lenient(z.string()), instance: lenient(z.string()) })` with `const lenient = <S extends z.ZodMiniType>(s: S) => z.catch(z.optional(s), undefined)`; then `const problem = await use(decode(Problem)(await res.json()))` (`package`)

## Use these instead

`ProblemDetails.toResponse`: `Response.json` with a different content type. That is the whole function.

- Nothing to install: `Response.json` (Fetch Standard) writes it; `await res.json()` reads it
- [valibot](https://www.npmjs.com/package/valibot): the lenient validator for incoming problem documents. Fits because: Standard Schema, so `decode(schema)(input)` from `@better-effect/schema` takes it as is; `fallback` and `looseObject` cover the RFC's leniency rules.
- [hono](https://www.npmjs.com/package/hono): server-side responses, including `c.json(problem, status, { 'content-type': 'application/problem+json' })`. Fits because: the code-first HTTP pick behind the Hono recipe (`airlocks/hono.ts`) (C21).

## Notes and gaps

- G8 ST-25 Problem Details already states that the the `airlocks/` recipes (DL-05) HTTP error mapping helpers produce RFC 9457 bodies. The concrete surface (a `problem()` helper, a `failures` record value, or a recipe option) is the open question Q-C21-03 from batch C21; this module adds no new question and its rows show the plain-platform spelling that works today.
- Client side: when `res.headers.get('content-type')?.startsWith('application/problem+json')`, decode with the lenient schema and turn it into the op's declared failure, e.g. `fail(new HttpStatusError({ status: res.status, problem }))` (class names from the C22 `fetch` recipe, Q-C22-01).
- Typed problems (a fixed `type` URI per failure) are app-defined `NamedError` failures mapped by the recipe's `failures` record (C21 `HttpApiError`).

---
<!-- file: api/packages/effect/http/Template.md -->

# packages/effect/http/Template → better-effect

Upstream purpose: A tagged template function that builds a string from a template literal whose placeholders may be plain values, optional values, or effects (run concurrently, results spliced in), and a second one that also accepts streams and yields the text as a stream of string chunks in template order. Values are converted to text as they are: there is no HTML escaping.

Module disposition: platform → a template literal with `await` inside an op; an `async function*` when the output should stream

Package fate: see package summary (`http/index`, batch C22): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PrimitiveValue` | type | `platform` | `string \| number \| bigint \| boolean \| null \| undefined` | Write the union where you need it; `String(x ?? '')` reproduces the empty-for-nullish rule |
| `Primitive` | type | `platform` | `xs.join('')` for arrays; the value itself otherwise | Arrays are concatenated without separator upstream |
| `Interpolated` | type | `platform` | The type of a `${…}` hole: any expression. For an op: `${await use(title)}` | No wrapper type: an op is awaited, an optional value is `x ?? ''` |
| `InterpolatedWithStream` | type | `platform` | `AsyncIterable<string>` consumed with `yield*` in an async generator | A stream is an async iterable (`@better-effect/stream` operates on those) |
| `Interpolated` | namespace | `not-needed` | Nothing to write: the op's spec declares errors and deps once, `op<{ errors: DbError; deps: { db: Db } }>()` | The namespace computes the error and requirement unions of all holes. Declared, not inferred (DL-02); namespaces are not erasable syntax (C-09) |
| `make` | function | `platform` | `const [title, body] = await use(all([loadTitle, loadBody])); return '<h1>' + title + '</h1>' + body` (or the same with a template literal) | `all` from `@better-effect/core` gives the concurrent evaluation upstream does for effect holes. Sequential is just two `await use(…)` calls |
| `stream` | function | `platform` | `async function* page() { yield '<ul>'; for await (const row of rows) yield '<li>' + row.name + '</li>'; yield '</ul>' }`, served as `new Response(ReadableStream.from(page()).pipeThrough(new TextEncoderStream()))` | `ReadableStream.from` is in Node 20+, Deno and Bun; in browsers build the stream with `new ReadableStream({ pull })` |

## You already have this

Template literals, but the holes can be effects. `await` inside the hole was available the whole time.

**Already in the language or runtime** (`platform`, 6)

- `Template.PrimitiveValue` (type) → `string | number | bigint | boolean | null | undefined`
- `Template.Primitive` (type) → `xs.join('')` for arrays; the value itself otherwise
- `Template.Interpolated` (type) → The type of a `${…}` hole: any expression. For an op: `${await use(title)}`
- `Template.InterpolatedWithStream` (type) → `AsyncIterable<string>` consumed with `yield*` in an async generator
- `Template.make` → `const [title, body] = await use(all([loadTitle, loadBody])); return '<h1>' + title + '</h1>' + body` (or the same with a template literal)
- `Template.stream` → `async function* page() { yield '<ul>'; for await (const row of rows) yield '<li>' + row.name + '</li>'; yield '</ul>' }`, served as `new Response(ReadableStream.from(page()).pipeThrough(new TextEncoderStream()))`

**The concept is gone; write this instead** (`not-needed`, 1)

- `Template.Interpolated` (namespace) → Nothing to write: the op's spec declares errors and deps once, `op<{ errors: DbError; deps: { db: Db } }>()`

## Use these instead

`Template.make`: string concatenation with a dependency on a runtime. For HTML you want escaping, which this never did.

- Nothing to install: template literals, `await`, `async function*`, `ReadableStream.from`, `TextEncoderStream`
- [hono](https://www.npmjs.com/package/hono): `html` tagged template from `hono/html` with automatic escaping and async/streaming helpers. Fits because: plain strings and promises, runs on every target runtime.
- [ghtml](https://www.npmjs.com/package/ghtml): small `html` tagged template with escaping, plus stream and async-generator variants. Fits because: no runtime, returns strings or Node streams.

## Notes and gaps

- Upstream splices values in verbatim. Anything user-controlled going into HTML needs escaping; the two picks do it by default, a bare template literal does not.
- Cancellation: an async generator stops when the consumer stops reading; pass `signal` from the op context to anything the generator awaits (CC-05).
- Error typing of a streamed body follows Q-C08-10 (stream error typing); nothing new is asked here.

---
<!-- file: api/packages/effect/http/Url.md -->

# packages/effect/http/Url → better-effect

Upstream purpose: Helpers around the WHATWG `URL` class: safe construction that returns a result instead of throwing (optionally appending query parameters and a fragment, relative to the page location in browsers), an error type for a failed construction, a copy-then-mutate helper, one copying setter per URL component, and getters and updaters for the query parameters as upstream's own parameter collection.

Module disposition: platform → the WHATWG `URL` class: `URL.parse(input, base)` (returns `null` instead of throwing), component setters on the object, `url.searchParams` for the query

Package fate: see package summary (`http/index`, batch C22): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UrlError` | class | `core` | `class BadUrl extends NamedError('BadUrl')<{ input: string }> {}` | App-defined `NamedError` failure, only needed when the string comes from outside. Same name as in the C22 `fetch` recipe (Q-C22-01) |
| `make` | const | `platform` | `const u = URL.parse(path, base); if (!u) return fail(new BadUrl({ input: path })); for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.append(k, String(v)); u.hash = hash ?? ''` | `URL.parse` is in Node 24+, Deno, Bun and current browsers. In a browser pass `document.baseURI` as `base` if relative inputs are expected; upstream does that implicitly |
| `fromString` | const | `platform` | `const u = URL.parse(input, base); if (!u) return fail(new BadUrl({ input }))`; as a plain check `URL.canParse(input, base)` | For a literal in source, `new URL('https://api.example.com')` and let a typo throw: that is a defect (DL-27) |
| `mutate` | const | `platform` | `const next = new URL(url); next.pathname = '/v2'; next.searchParams.set('page', '2')` | Copy, then assign. One spelling; no data-first/data-last pair (DL-04) |
| `setHash` | const | `platform` | `const u = new URL(url); u.hash = 'section-2'` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setHost` | const | `platform` | `const u = new URL(url); u.host = 'example.com:8443'` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setHostname` | const | `platform` | `const u = new URL(url); u.hostname = 'example.com'` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setHref` | const | `platform` | `const u = new URL(href)` | Replacing the whole href of a copy is constructing a new URL. The setter throws on an invalid value, like the constructor |
| `setPassword` | const | `platform` | `const u = new URL(url); u.password = reveal(secret)` | `reveal` from `@better-effect/config` (accepted `redacted`/`reveal` proposal) when the password is held redacted. Do not log `u.href` afterwards; see `http/UrlParams#redactUrl` |
| `setPathname` | const | `platform` | `const u = new URL(url); u.pathname = '/users/' + encodeURIComponent(id)` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setPort` | const | `platform` | `const u = new URL(url); u.port = String(port)` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setProtocol` | const | `platform` | `const u = new URL(url); u.protocol = 'https:'` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setSearch` | const | `platform` | `const u = new URL(url); u.search = '?page=2'` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setUsername` | const | `platform` | `const u = new URL(url); u.username = user` | `URL` is mutable; copy first with `new URL(url)` when the original must stay untouched. One spelling; no data-first/data-last pair (DL-04) |
| `setUrlParams` | const | `platform` | `const u = new URL(url); u.search = new URLSearchParams({ page: '2', q }).toString()` | Replaces the whole query. To change one key keep the rest: `u.searchParams.set('page', '2')` |
| `urlParams` | const | `platform` | `url.searchParams` | A live `URLSearchParams` view on the URL; no second collection type (see `http/UrlParams`) |
| `modifyUrlParams` | const | `platform` | `const u = new URL(url); u.searchParams.delete('cursor'); u.searchParams.append('tag', 'new')` | Mutating `searchParams` updates `u.search` and `u.href` |

## You already have this

`URL` has setters. This module wraps each one in a function that copies the URL, calls the setter, and comes in two argument orders.

**Already in the language or runtime** (`platform`, 16)

- `Url.make` → `const u = URL.parse(path, base); if (!u) return fail(new BadUrl({ input: path })); for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.append(k, String(v)); u.hash = hash ?? ''`
- `Url.fromString` → `const u = URL.parse(input, base); if (!u) return fail(new BadUrl({ input }))`; as a plain check `URL.canParse(input, base)`
- `Url.mutate` → `const next = new URL(url); next.pathname = '/v2'; next.searchParams.set('page', '2')`
- `Url.setHash` → `const u = new URL(url); u.hash = 'section-2'`
- `Url.setHost` → `const u = new URL(url); u.host = 'example.com:8443'`
- `Url.setHostname` → `const u = new URL(url); u.hostname = 'example.com'`
- `Url.setHref` → `const u = new URL(href)`
- `Url.setPassword` → `const u = new URL(url); u.password = reveal(secret)`
- `Url.setPathname` → `const u = new URL(url); u.pathname = '/users/' + encodeURIComponent(id)`
- `Url.setPort` → `const u = new URL(url); u.port = String(port)`
- `Url.setProtocol` → `const u = new URL(url); u.protocol = 'https:'`
- `Url.setSearch` → `const u = new URL(url); u.search = '?page=2'`
- `Url.setUsername` → `const u = new URL(url); u.username = user`
- `Url.setUrlParams` → `const u = new URL(url); u.search = new URLSearchParams({ page: '2', q }).toString()`
- `Url.urlParams` → `url.searchParams`
- `Url.modifyUrlParams` → `const u = new URL(url); u.searchParams.delete('cursor'); u.searchParams.append('tag', 'new')`

**Provided or proposed by better-effect, or still open** (1)

- `Url.UrlError` → `class BadUrl extends NamedError('BadUrl')<{ input: string }> {}` (`core`)

## Use these instead

`Url.setPort`: for when `u.port = '8080'` did not have enough type parameters.

- Nothing to install: `URL`, `URL.parse`, `URL.canParse`, `URLSearchParams`, `encodeURIComponent`
- [ufo](https://www.npmjs.com/package/ufo): URL string utilities (`joinURL`, `withQuery`, `withBase`, `parseURL`) for paths that are not absolute URLs. Fits because: pure functions over strings, no classes, works on every runtime.

## Notes and gaps

- Failure typing follows the C17 convention: a URL from configuration or user input fails with a typed `NamedError` value; a URL written in source throws (DL-27). `URL.parse` returning `null` makes the first case one line without `try`.
- Relative paths without an origin (`/users?page=2`) are not URLs. Build them with string concatenation and `new URLSearchParams(…).toString()`, or `withQuery` from `ufo`.
- Target docs page: "Plain data: use the platform", section "URLs and query strings (upstream: Url, UrlParams)".

---
<!-- file: api/packages/effect/http/UrlParams.md -->

# packages/effect/http/UrlParams → better-effect

Upstream purpose: An immutable, ordered collection of query parameters (key/value pairs whose values may be redacted secrets), built from records, pair lists, nested objects (flattened to bracket keys) or `URLSearchParams`; with get/set/append/remove helpers, conversion to a query string or a record, an equivalence, and redaction helpers that hide values of sensitive parameter names and URL userinfo when URLs are printed, traced or put into errors, driven by an ambient list of names.

Module disposition: platform → `URLSearchParams` (and `url.searchParams`); nested objects go through `qs`; log and span redaction is a small function over `URL` plus the logger's own redaction

Package fate: see package summary (`http/index`, batch C22): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UrlParams` | interface | `platform` | `URLSearchParams` | Iterable of `[key, value]` pairs, duplicates allowed, insertion order kept |
| `isUrlParams` | const | `platform` | `x instanceof URLSearchParams` | A platform class, so `instanceof` works |
| `Input` | type | `platform` | `ConstructorParameters<typeof URLSearchParams>[0]`: a query string, a `Record<string, string>`, a list of pairs, or another `URLSearchParams` | The constructor already accepts every flat shape |
| `Coercible` | type | `platform` | `String(value)` at the call: `new URLSearchParams({ page: String(page), active: String(active) })` | Explicit conversion. Decide yourself what `null` means; upstream writes the text `null` |
| `CoercibleRecord` | type | `out-of-scope` | `qs.stringify({ filter: { status: 'open' }, tag: ['a', 'b'] }, { arrayFormat: 'repeat' })` → `filter[status]=open&tag=a&tag=b` | Bracket notation for nested objects is a convention, not a standard; `qs` is the library that defines it in practice |
| `make` | const | `platform` | `new URLSearchParams([['tag', 'a'], ['tag', 'b']])` | Pairs in, ordered multi-map out |
| `fromInput` | const | `platform` | `const toParams = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => v === undefined ? [] : [v].flat().map((x) => [k, String(x)])))` | Skips `undefined`, repeats the key for arrays. Nested objects: `new URLSearchParams(qs.stringify(o, { arrayFormat: 'repeat' }))` |
| `Equivalence` | const | `platform` | `a.toString() === b.toString()` | Order-sensitive, like upstream. Call `a.sort(); b.sort()` on copies first for an order-insensitive check |
| `empty` | const | `platform` | `new URLSearchParams()` | Not a shared constant, because the class is mutable |
| `getAll` | const | `platform` | `p.getAll('tag')` | `string[]`, empty when absent |
| `getFirst` | const | `platform` | `p.get('page') ?? undefined` | `get` returns `null` when absent; optional values are `T \| undefined` in better-effect |
| `getLast` | const | `platform` | `p.getAll('page').at(-1)` | `undefined` when absent |
| `set` | const | `platform` | `p.set('page', String(n))` | Replaces every value of the key. It keeps the first occurrence's position, where upstream moves the key to the end. `URLSearchParams` is mutable and ordered; copy with `new URLSearchParams(p)` when the original must stay untouched |
| `transform` | const | `platform` | `new URLSearchParams([...p].filter(([k]) => !k.startsWith('utm_')))` | Spread to pairs, use array methods, construct again |
| `setAll` | const | `platform` | `for (const [k, v] of Object.entries(patch)) p.set(k, String(v))` | Keys in the patch replace existing ones; other keys stay |
| `append` | const | `platform` | `p.append('tag', 'new')` | Adds without removing |
| `appendAll` | const | `platform` | `for (const [k, v] of new URLSearchParams(more)) p.append(k, v)` | Loop |
| `remove` | const | `platform` | `p.delete('cursor')` | Removes every value of the key; `p.delete('tag', 'a')` removes one pair |
| `toString` | const | `platform` | `p.toString()` | No leading `?`; `url.search = p.toString()` adds it |
| `toRecord` | const | `platform` | `Object.fromEntries([...new Set(p.keys())].map((k) => [k, p.getAll(k).length > 1 ? p.getAll(k) : p.get(k)!]))`; when duplicates do not matter `Object.fromEntries(p)` | Repeated keys become arrays, single keys stay strings, as upstream does. To validate, `decode(Query)(Object.fromEntries(p))` |
| `toReadonlyRecord` | const | `platform` | The same expression, typed `Readonly<Record<string, string \| readonly string[]>>` | Readonly is a type annotation, not a second function |
| `redact` | const | `package` | `[...p].map(([k, v]) => [k, isSecret(k) ? redacted(v) : v] as const)` with `redacted` from `@better-effect/config` | Reuses the accepted `redacted`/`reveal` proposal, same as `http/Headers#redact` in C22; no new API |
| `isRedactedName` | const | `platform` | `const SECRET = [/^x-amz-/i, 'Signature', 'sig', 'AWSAccessKeyId', 'X-Goog-Signature']; const isSecret = (name: string) => SECRET.some((p) => typeof p === 'string' ? p.toLowerCase() === name.toLowerCase() : p.test(name))` | `Array.prototype.some` with `RegExp.test`; same shape as `http/Headers#isRedactedName` in C22 |
| `redactUrl` | const | `platform` | `const safeUrl = (input: string) => { const u = URL.parse(input); if (!u) return 'invalid-url'; if (u.username \|\| u.password) { u.username = 'REDACTED'; u.password = 'REDACTED' } for (const k of new Set(u.searchParams.keys())) if (isSecret(k)) u.searchParams.set(k, 'REDACTED'); return u.href }` | Use it where a URL enters a log line, a span attribute or a failure: `new HttpStatusError({ status, url: safeUrl(url) })`. Upstream works on the raw string so it also copes with unparseable input; this version reports those as `invalid-url` |
| `CurrentRedactedNames` | const | `not-needed` | `const SECRET = [...]` as a module constant (see `isRedactedName`); for logs, the logger's own option such as pino `redact` | No ambient references (same as `http/Headers#CurrentRedactedNames` in C22). The default list upstream ships is the signed-URL parameters of AWS, Azure and Google Cloud |

## You already have this

`URLSearchParams` already is an ordered multi-map of query parameters. This is that, immutable, with a brand.

**Already in the language or runtime** (`platform`, 22)

- `UrlParams.UrlParams` (interface) → `URLSearchParams`
- `UrlParams.isUrlParams` → `x instanceof URLSearchParams`
- `UrlParams.Input` (type) → `ConstructorParameters<typeof URLSearchParams>[0]`: a query string, a `Record<string, string>`, a list of pairs, or another `URLSearchParams`
- `UrlParams.Coercible` (type) → `String(value)` at the call: `new URLSearchParams({ page: String(page), active: String(active) })`
- `UrlParams.make` → `new URLSearchParams([['tag', 'a'], ['tag', 'b']])`
- `UrlParams.fromInput` → `const toParams = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => v === undefined ? [] : [v].flat().map((x) => [k, String(x)])))`
- `UrlParams.Equivalence` → `a.toString() === b.toString()`
- `UrlParams.empty` → `new URLSearchParams()`
- `UrlParams.getAll` → `p.getAll('tag')`
- `UrlParams.getFirst` → `p.get('page') ?? undefined`
- `UrlParams.getLast` → `p.getAll('page').at(-1)`
- `UrlParams.set` → `p.set('page', String(n))`
- `UrlParams.transform` → `new URLSearchParams([...p].filter(([k]) => !k.startsWith('utm_')))`
- `UrlParams.setAll` → `for (const [k, v] of Object.entries(patch)) p.set(k, String(v))`
- `UrlParams.append` → `p.append('tag', 'new')`
- `UrlParams.appendAll` → `for (const [k, v] of new URLSearchParams(more)) p.append(k, v)`
- `UrlParams.remove` → `p.delete('cursor')`
- `UrlParams.toString` → `p.toString()`
- `UrlParams.toRecord` → `Object.fromEntries([...new Set(p.keys())].map((k) => [k, p.getAll(k).length > 1 ? p.getAll(k) : p.get(k)!]))`; when duplicates do not matter `Object.fromEntries(p)`
- `UrlParams.toReadonlyRecord` → The same expression, typed `Readonly<Record<string, string | readonly string[]>>`
- `UrlParams.isRedactedName` → `const SECRET = [/^x-amz-/i, 'Signature', 'sig', 'AWSAccessKeyId', 'X-Goog-Signature']; const isSecret = (name: string) => SECRET.some((p) => typeof p === 'string' ? p.toLowerCase() === name.toLowerCase() : p.test(name))`
- `UrlParams.redactUrl` → `const safeUrl = (input: string) => { const u = URL.parse(input); if (!u) return 'invalid-url'; if (u.username || u.password) { u.username = 'REDACTED'; u.password = 'REDACTED' } for (const k of new Set(u.searchParams.keys())) if (isSecret(k)) u.searchParams.set(k, 'REDACTED'); return u.href }`

**The concept is gone; write this instead** (`not-needed`, 1)

- `UrlParams.CurrentRedactedNames` → `const SECRET = [...]` as a module constant (see `isRedactedName`); for logs, the logger's own option such as pino `redact`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `UrlParams.CoercibleRecord` (type) → `qs.stringify({ filter: { status: 'open' }, tag: ['a', 'b'] }, { arrayFormat: 'repeat' })` → `filter[status]=open&tag=a&tag=b`

**Provided or proposed by better-effect, or still open** (1)

- `UrlParams.redact` → `[...p].map(([k, v]) => [k, isSecret(k) ? redacted(v) : v] as const)` with `redacted` from `@better-effect/config` (`package`)

## Use these instead

`UrlParams.getFirst`: returns an `Option` so you can unwrap what `p.get('k')` would have told you directly.

- Nothing to install: `URLSearchParams`, `url.searchParams`, `Object.fromEntries`
- [qs](https://www.npmjs.com/package/qs): nested objects and arrays in bracket notation, both directions. Fits because: pure functions over plain objects; the de facto definition of `a[b]=1`.
- [query-string](https://www.npmjs.com/package/query-string): query strings with typed parsing options (numbers, booleans, array formats). Fits because: ESM, no dependencies on a framework, returns plain objects.
- [pino](https://www.npmjs.com/package/pino): log redaction by path (`redact: ['req.query.token']`). Fits because: redaction belongs to the logger configuration (CC-07), not to a URL collection type.

## Notes and gaps

- Redaction in telemetry: `@better-effect/opentelemetry` `withSpan` does not record URLs by itself. If an op adds `url.full` as a span attribute, pass it through `safeUrl` first; HTTP auto-instrumentations have their own redaction settings, which are theirs to configure.
- Values held as `redacted(...)` must be revealed explicitly when building the query: `p.set('token', reveal(token))`. `URLSearchParams` stores strings only, which is why upstream needed its own collection to keep secrets wrapped. In better-effect the secret stays wrapped in `deps`/config until the line that builds the request.
- Immutability: upstream returns a new collection from every helper. With `URLSearchParams` you copy once (`new URLSearchParams(p)`) and mutate the copy; inside a function that built the object nothing else can observe the mutation.
- Target docs page: "Plain data: use the platform", section "URLs and query strings (upstream: Url, UrlParams)".

---
<!-- file: api/packages/effect/jose/JoseError.md -->

# packages/effect/jose/JoseError → better-effect

Upstream purpose: The error model of the JOSE modules: one wrapper error carrying a `reason`, where the reason is one of eleven tagged classes (malformed token, unusable key, crypto backend failure, rejected argument, algorithm not allowed, bad signature, failed decryption, no matching key, ambiguous key, key set unavailable, claim validation failed with the claim name and why), plus guards for the wrapper and for a reason.

Module disposition: core → two app-defined `NamedError` failures in `@better-effect/core` (`TokenRejected`, `KeysUnavailable`), produced by one mapper passed to `airlock` around the `jose` call

Package fate: see package summary (`jose/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `InvalidToken` | class | `core` | `new TokenRejected({ code: e.code })` for `errors.JWSInvalid`, `errors.JWTInvalid`, `errors.JWEInvalid` (codes `ERR_JWS_INVALID`, `ERR_JWT_INVALID`, `ERR_JWE_INVALID`) | Malformed input from outside is a typed failure. With `class TokenRejected extends NamedError('TokenRejected')<{ code: string; claim?: string }> {}` |
| `InvalidKey` | class | `platform` | Let `importJWK` / `importSPKI` throw for your own keys; for keys from outside `airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => importJWK(jwk, alg))` | Same split as C17 `crypto/CryptoError`: your own broken key is a defect (DL-27), a key supplied by a third party is a `NamedError` failure |
| `CryptoFailed` | class | `platform` | Nothing to map: an unsupported algorithm throws `errors.JOSENotSupported` (or a `DOMException` from Web Crypto) | Wrong arguments and broken own keys are defects, i.e. thrown values that `run` reports as `defect` (DL-27). No handler can repair a runtime that lacks the algorithm |
| `InvalidArgument` | class | `platform` | Nothing to map: `jose` throws a `TypeError` for a bad option | Wrong arguments and broken own keys are defects, i.e. thrown values that `run` reports as `defect` (DL-27) |
| `AlgorithmNotAllowed` | class | `core` | `new TokenRejected({ code: 'ERR_JOSE_ALG_NOT_ALLOWED' })` from `errors.JOSEAlgNotAllowed` | Always pass `algorithms: ['ES256']` to verification so this check exists |
| `SignatureVerificationFailed` | class | `core` | `new TokenRejected({ code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' })` from `errors.JWSSignatureVerificationFailed` | For tokens the failure is a value, not a boolean: there is no payload to return (the C17 rule 'verify returns boolean' applies to raw signatures) |
| `DecryptionFailed` | class | `core` | `new TokenRejected({ code: 'ERR_JWE_DECRYPTION_FAILED' })` from `errors.JWEDecryptionFailed` | Deliberately carries no detail, as upstream |
| `KeyNotFound` | class | `core` | `new TokenRejected({ code: 'ERR_JWKS_NO_MATCHING_KEY' })` from `errors.JWKSNoMatchingKey` | `createRemoteJWKSet` already refetches once (subject to its cooldown) before reporting this |
| `AmbiguousKey` | class | `core` | `new TokenRejected({ code: 'ERR_JWKS_MULTIPLE_MATCHING_KEYS' })` from `errors.JWKSMultipleMatchingKeys` | The issuer must publish `kid`s; the consumer cannot fix it |
| `KeySetUnavailable` | class | `core` | `new KeysUnavailable({ cause: e })` for `errors.JWKSTimeout`, `errors.JWKSInvalid` and any non-JOSE rejection (network); with `class KeysUnavailable extends NamedError('KeysUnavailable')<{ cause: unknown }> {}` | The one retryable failure, so it gets its own tag: `retry(verifyOp, { times: 2, retryOnError: 'KeysUnavailable' })`. Retryability lives in the retry options, not on the error (C20 convention) |
| `ClaimValidationFailed` | class | `core` | `new TokenRejected({ code: e.code, claim: e.claim })` from `errors.JWTClaimValidationFailed` and `errors.JWTExpired` (`e.claim` is `'exp'`, `'iss'`, `'aud'`, …; `e.reason` says why) | Log `claim`; answer the client with a bare 401 |
| `JoseErrorReason` | type | `core` | `type TokenFailure = TokenRejected \| KeysUnavailable` | A flat union of `NamedError` failures; no wrapper with a `reason` inside (C20 convention: flat unions) |
| `JoseError` | class | `core` | `const toTokenFailure = (e: unknown): TokenFailure => e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && !(e instanceof errors.JWKSInvalid) ? new TokenRejected({ code: e.code, claim: e instanceof errors.JWTClaimValidationFailed \|\| e instanceof errors.JWTExpired ? e.claim : undefined }) : new KeysUnavailable({ cause: e })` | Used as `airlock({ classify: toTokenFailure })(() => jwtVerify(token, jwks, opts))`. `errors` is exported by `jose` |
| `isJoseError` | const | `platform` | `e instanceof errors.JOSEError` on a caught value; `e.name === 'TokenRejected'` on a failure | `instanceof` works because `jose` exports its error classes; `name` narrows a `NamedError` union |
| `isJoseErrorReason` | const | `platform` | `switch (failure.name) { case 'TokenRejected': … case 'KeysUnavailable': … }` | A switch on `name` is exhaustive under `@better-effect/lint` `exhaustive-recover` |

## You already have this

Eleven reasons inside one error inside one effect. A caller does two things with a bad token: answer 401, or retry the key fetch.

**Already in the language or runtime** (`platform`, 5)

- `JoseError.InvalidKey` → Let `importJWK` / `importSPKI` throw for your own keys; for keys from outside `airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => importJWK(jwk, alg))`
- `JoseError.CryptoFailed` → Nothing to map: an unsupported algorithm throws `errors.JOSENotSupported` (or a `DOMException` from Web Crypto)
- `JoseError.InvalidArgument` → Nothing to map: `jose` throws a `TypeError` for a bad option
- `JoseError.isJoseError` → `e instanceof errors.JOSEError` on a caught value; `e.name === 'TokenRejected'` on a failure
- `JoseError.isJoseErrorReason` → `switch (failure.name) { case 'TokenRejected': … case 'KeysUnavailable': … }`

**Provided or proposed by better-effect, or still open** (10)

- `JoseError.InvalidToken` → `new TokenRejected({ code: e.code })` for `errors.JWSInvalid`, `errors.JWTInvalid`, `errors.JWEInvalid` (codes `ERR_JWS_INVALID`, `ERR_JWT_INVALID`, `ERR_JWE_INVALID`) (`core`)
- `JoseError.AlgorithmNotAllowed` → `new TokenRejected({ code: 'ERR_JOSE_ALG_NOT_ALLOWED' })` from `errors.JOSEAlgNotAllowed` (`core`)
- `JoseError.SignatureVerificationFailed` → `new TokenRejected({ code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' })` from `errors.JWSSignatureVerificationFailed` (`core`)
- `JoseError.DecryptionFailed` → `new TokenRejected({ code: 'ERR_JWE_DECRYPTION_FAILED' })` from `errors.JWEDecryptionFailed` (`core`)
- `JoseError.KeyNotFound` → `new TokenRejected({ code: 'ERR_JWKS_NO_MATCHING_KEY' })` from `errors.JWKSNoMatchingKey` (`core`)
- `JoseError.AmbiguousKey` → `new TokenRejected({ code: 'ERR_JWKS_MULTIPLE_MATCHING_KEYS' })` from `errors.JWKSMultipleMatchingKeys` (`core`)
- `JoseError.KeySetUnavailable` → `new KeysUnavailable({ cause: e })` for `errors.JWKSTimeout`, `errors.JWKSInvalid` and any non-JOSE rejection (network); with `class KeysUnavailable extends NamedError('KeysUnavailable')<{ cause: unknown }> {}` (`core`)
- `JoseError.ClaimValidationFailed` → `new TokenRejected({ code: e.code, claim: e.claim })` from `errors.JWTClaimValidationFailed` and `errors.JWTExpired` (`e.claim` is `'exp'`, `'iss'`, `'aud'`, …; `e.reason` says why) (`core`)
- `JoseError.JoseErrorReason` (type) → `type TokenFailure = TokenRejected | KeysUnavailable` (`core`)
- `JoseError.JoseError` → `const toTokenFailure = (e: unknown): TokenFailure => e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && !(e instanceof errors.JWKSInvalid) ? new TokenRejected({ code: e.code, claim: e instanceof errors.JWTClaimValidationFailed || e instanceof errors.JWTExpired ? e.claim : undefined }) : new KeysUnavailable({ cause: e })` (`core`)

## Use these instead

`JoseError.isJoseErrorReason`: a guard to check that the thing inside your error is one of the things that can be inside your error.

- Nothing to install: `instanceof` and a `switch` on `name`
- [jose](https://www.npmjs.com/package/jose): its `errors` export: one class per failure, each with a stable `code`. Fits because: plain `Error` subclasses you map once; no wrapper type leaks into your op signatures.

## Notes and gaps

- The mapper treats every non-JOSE rejection as `KeysUnavailable`. That is right for network failures while fetching a remote key set. It would also catch a programming error thrown inside the call (for example a `TypeError` for a wrong key type). Keep the mapper for the verification call only, where the inputs are a token string and a prepared key, so such errors cannot arise from user input.
- HTTP mapping, using the C21 recipe spelling (Q-C21-01): `failures: { TokenRejected: 401, KeysUnavailable: 503 }`.
- Two classes are a recommendation for the docs recipe, not a better-effect export. If the team prefers one tag per upstream reason, the mapper grows by a `switch (e.code)`; the convention that failures are flat `NamedError` unions stays.

---
<!-- file: api/packages/effect/jose/Jwe.md -->

# packages/effect/jose/Jwe → better-effect

Upstream purpose: Compact JWE with direct symmetric encryption only (`alg: dir`, `enc: A256GCM`): a schema and type for the protected header, the header fields a caller may set, an encrypt function that produces a compact token with a fresh random IV, and a decrypt function that takes a key or a function choosing the key from the header and returns header, plaintext and key.

Module disposition: out-of-scope → `CompactEncrypt` and `compactDecrypt` from the `jose` package, the decrypt call lifted with `airlock`

Package fate: see package summary (`jose/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProtectedHeader` | const | `out-of-scope` | Nothing to validate by hand: `compactDecrypt` checks the header and returns it as `protectedHeader` | Restrict what you accept with `{ keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] }` |
| `ProtectedHeader` | type | `out-of-scope` | `import type { CompactJWEHeaderParameters } from 'jose'` | `{ alg, enc, kid?, typ?, cty?, … }` |
| `Header` | interface | `out-of-scope` | The argument of `.setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid, typ, cty })` | You state `alg` and `enc` yourself; upstream fixes them and forbids overriding |
| `Decrypted` | interface | `out-of-scope` | `import type { CompactDecryptResult } from 'jose'`: `{ plaintext: Uint8Array, protectedHeader }` | The key is the one you passed, or returned from your key function; it is not echoed back |
| `encrypt` | const | `out-of-scope` | `const token = await new CompactEncrypt(plaintext).setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid }).encrypt(key)` | A fresh 96-bit IV per call is generated by the library. `key` is a 256-bit `CryptoKey` or `Uint8Array` |
| `decrypt` | const | `out-of-scope` | `const { plaintext, protectedHeader } = await use(airlock({ classify: toTokenFailure })(() => compactDecrypt(token, key, { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] })))` | Key selection by header: pass `(header) => keys[header.kid!]` instead of `key`. `toTokenFailure` is the app-owned mapper shown in `jose/JoseError` |

## You already have this

Five base64url segments separated by dots. Somebody already wrote the careful version of this, and audits it.

**Not ours to ship; write or use this instead** (`out-of-scope`, 6)

- `Jwe.ProtectedHeader` → Nothing to validate by hand: `compactDecrypt` checks the header and returns it as `protectedHeader`
- `Jwe.ProtectedHeader` (type) → `import type { CompactJWEHeaderParameters } from 'jose'`
- `Jwe.Header` (interface) → The argument of `.setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid, typ, cty })`
- `Jwe.Decrypted` (interface) → `import type { CompactDecryptResult } from 'jose'`: `{ plaintext: Uint8Array, protectedHeader }`
- `Jwe.encrypt` → `const token = await new CompactEncrypt(plaintext).setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid }).encrypt(key)`
- `Jwe.decrypt` → `const { plaintext, protectedHeader } = await use(airlock({ classify: toTokenFailure })(() => compactDecrypt(token, key, { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] })))`

## Use these instead

`Jwe.encrypt`: AES-GCM with a JSON header in front. `jose` has shipped that on every runtime for years.

- Nothing to install: for raw AES-GCM without the token format: `crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)` (see C17 `crypto/Aead`)
- [jose](https://www.npmjs.com/package/jose): JWE compact, flattened and general serializations with every registered algorithm. Fits because: promise API over Web Crypto, zero dependencies, runs on Node, Bun, Deno, browsers and Workers.

## Notes and gaps

- Upstream accepts the token as a redacted string. Here the token is a `string`; hold it as `redacted(token)` from `@better-effect/config` while it travels through your code and `reveal` it at the call.
- Upstream supports only `dir` + `A256GCM`. `jose` supports the full registry; the two option lists in the `decrypt` row restore the narrow allow-list.

---
<!-- file: api/packages/effect/jose/Jwk.md -->

# packages/effect/jose/Jwk → better-effect

Upstream purpose: Keys for JOSE: schemas and types for the supported signature algorithm names and for public, private and symmetric JWKs; key objects that bind imported key material to exactly one algorithm and an optional key id; generation of key pairs and secrets; import from JWK, SPKI and PKCS#8 (DER or PEM); export back to those formats with private material redacted; and RFC 7638 thumbprints and RFC 9278 thumbprint URIs.

Module disposition: out-of-scope → `generateKeyPair`, `generateSecret`, `importJWK`, `importSPKI`, `importPKCS8`, `exportJWK`, `exportSPKI`, `exportPKCS8`, `calculateJwkThumbprint` from the `jose` package; keys are `CryptoKey`s

Package fate: see package summary (`jose/index`)

## Exports (33)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AsymmetricAlgorithm` | const | `package` | `const AsymmetricAlgorithm = z.enum(['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'])`, used as `decode(AsymmetricAlgorithm)(input)` | Only needed when the algorithm name arrives as data (configuration). Valibot spelling; any Standard Schema validator works |
| `AsymmetricAlgorithm` | type | `platform` | `type AsymmetricAlgorithm = 'RS256' \| 'RS384' \| 'RS512' \| 'PS256' \| 'PS384' \| 'PS512' \| 'ES256' \| 'ES384' \| 'ES512' \| 'EdDSA'` | A string-literal union |
| `Algorithm` | const | `package` | `const JwsAlgorithm = z.enum(['HS256', 'HS384', 'HS512', 'RS256', 'ES256', 'EdDSA' /* … the ones you accept */])` | List what you accept, not what exists |
| `Algorithm` | type | `platform` | `type JwsAlgorithm = 'HS256' \| 'HS384' \| 'HS512' \| AsymmetricAlgorithm` | A string-literal union |
| `HmacAlgorithm` | type | `platform` | `type HmacAlg = 'HS256' \| 'HS384' \| 'HS512'` | A string-literal union |
| `SecretAlgorithm` | type | `platform` | `type SecretAlg = HmacAlg \| 'dir'` | `dir` means the key encrypts content directly (A256GCM) |
| `PublicJwk` | const | `out-of-scope` | `await importJWK(jwk, 'ES256')` rejects a malformed or mismatched JWK; for a syntax-only check, a validator such as `z.looseObject({ kty: z.enum(['RSA', 'EC', 'OKP']), kid: z.optional(z.string()) })` | Importing is the real validation. Private members in a JWK meant to be public: check `!('d' in jwk)` |
| `PublicJwk` | type | `out-of-scope` | `import type { JWK } from 'jose'` (or the lib type `JsonWebKey`) | One JWK type; `kty` discriminates |
| `PrivateJwk` | const | `out-of-scope` | `await importJWK(reveal(privateJwk), 'ES256')` | Same: importing validates |
| `PrivateJwk` | type | `out-of-scope` | `import type { JWK } from 'jose'`, held as `redacted(jwk)` | Private material stays wrapped until the import call |
| `SecretJwk` | const | `out-of-scope` | `z.object({ kty: z.literal('oct'), k: z.string(), kid: z.optional(z.string()), alg: z.optional(z.string()) })` | A two-field object |
| `SecretJwk` | type | `out-of-scope` | `import type { JWK } from 'jose'` with `kty: 'oct'` | Octet-sequence key |
| `PublicKey` | interface | `platform` | `CryptoKey` (`key.type === 'public'`); keep the id next to it when needed: `{ key, kid }` | `CryptoKey` is the key type everywhere (C17 convention: platform types replace opaque upstream types). It already carries its algorithm and usages and never prints its bytes |
| `PrivateKey` | interface | `platform` | `CryptoKey` (`key.type === 'private'`), created with `extractable: false` unless it must be exported | `CryptoKey` is the key type everywhere (C17 convention: platform types replace opaque upstream types). It already carries its algorithm and usages and never prints its bytes |
| `SecretKey` | interface | `platform` | `CryptoKey` (`key.type === 'secret'`) or `Uint8Array` for HMAC secrets | `jose` accepts both |
| `SigningKey` | type | `platform` | `CryptoKey \| Uint8Array` (private key, or HMAC secret) | The parameter type of `.sign(key)` in `jose` |
| `VerificationKey` | type | `platform` | `CryptoKey \| Uint8Array` (public key, or HMAC secret), or a key-set function | The parameter type of `jwtVerify(token, key)` |
| `KeyPair` | interface | `platform` | `CryptoKeyPair`-like `{ publicKey: CryptoKey; privateKey: CryptoKey }` as returned by `generateKeyPair` | Export to JWKs only when you need to store or publish them |
| `GenerateKeyPairOptions` | interface | `out-of-scope` | `{ extractable: true, modulusLength: 3072 }` as the second argument of `generateKeyPair` | `kid` is not a property of the key: add it to the exported JWK |
| `generateKeyPair` | const | `out-of-scope` | `const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true }); const jwk = { ...(await exportJWK(publicKey)), alg: 'ES256', use: 'sig', kid }` | Without `extractable: true` the private key cannot be exported, which is the safer default for keys that live in one process |
| `generateSecret` | const | `out-of-scope` | `const key = await generateSecret('HS256', { extractable: true }); const jwk = redacted({ ...(await exportJWK(key)), alg: 'HS256', kid })` | `'A256GCM'` for a direct-encryption key. `redacted` from `@better-effect/config` |
| `importPublic` | const | `out-of-scope` | `const key = await importJWK(jwk, 'ES256')` | Rejects when the JWK does not fit the algorithm. From a third party: wrap in `airlock({ classify: (cause) => new InvalidKey({ cause }) })(…)` |
| `importPrivate` | const | `out-of-scope` | `const key = await importJWK(reveal(privateJwk), 'ES256')` | Do it once in `wire`, not per request |
| `importSpki` | const | `out-of-scope` | `const key = await importSPKI(pem, 'ES256')`; DER bytes: `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])` | `jose` takes PEM text; Web Crypto takes DER |
| `importPkcs8` | const | `out-of-scope` | `const key = await importPKCS8(reveal(pem), 'ES256')`; DER bytes: `crypto.subtle.importKey('pkcs8', der, alg, false, ['sign'])` | The usual way a signing key arrives from a secret manager |
| `importSecret` | const | `out-of-scope` | `const key = await importJWK(reveal(secretJwk), 'HS256')`; from raw text `new TextEncoder().encode(reveal(secret))` | Returns the key bytes as `Uint8Array`, which every `jose` function accepts |
| `exportPublic` | const | `out-of-scope` | `const jwk = { ...(await exportJWK(publicKey)), alg: 'ES256', use: 'sig', kid }` | `exportJWK` returns the key members; the metadata is yours to add |
| `exportPrivate` | const | `out-of-scope` | `const jwk = redacted({ ...(await exportJWK(privateKey)), alg: 'ES256', use: 'sig', kid })` | Only for keys created extractable |
| `exportSpki` | function | `out-of-scope` | `const pem = await exportSPKI(publicKey)`; DER: `new Uint8Array(await crypto.subtle.exportKey('spki', publicKey))` | PEM from `jose`, DER from Web Crypto |
| `exportPkcs8` | function | `out-of-scope` | `const pem = redacted(await exportPKCS8(privateKey))`; DER: `redacted(new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)))` | Wrap the result yourself; upstream returns it redacted |
| `ThumbprintInput` | type | `out-of-scope` | `JWK` (export a `CryptoKey` first with `exportJWK`) | The thumbprint is defined over the public members of the JWK |
| `thumbprint` | const | `out-of-scope` | `const kid = await calculateJwkThumbprint(jwk, 'sha256')` | RFC 7638, unpadded base64url; a common way to derive `kid` |
| `thumbprintUri` | const | `out-of-scope` | `const uri = await calculateJwkThumbprintUri(jwk, 'sha256')` | RFC 9278: `urn:ietf:params:oauth:jwk-thumbprint:sha-256:…` |

## You already have this

A key type that wraps a key type that wraps `CryptoKey`, so that the algorithm the `CryptoKey` already records can be recorded again.

**Already in the language or runtime** (`platform`, 10)

- `Jwk.AsymmetricAlgorithm` (type) → `type AsymmetricAlgorithm = 'RS256' | 'RS384' | 'RS512' | 'PS256' | 'PS384' | 'PS512' | 'ES256' | 'ES384' | 'ES512' | 'EdDSA'`
- `Jwk.Algorithm` (type) → `type JwsAlgorithm = 'HS256' | 'HS384' | 'HS512' | AsymmetricAlgorithm`
- `Jwk.HmacAlgorithm` (type) → `type HmacAlg = 'HS256' | 'HS384' | 'HS512'`
- `Jwk.SecretAlgorithm` (type) → `type SecretAlg = HmacAlg | 'dir'`
- `Jwk.PublicKey` (interface) → `CryptoKey` (`key.type === 'public'`); keep the id next to it when needed: `{ key, kid }`
- `Jwk.PrivateKey` (interface) → `CryptoKey` (`key.type === 'private'`), created with `extractable: false` unless it must be exported
- `Jwk.SecretKey` (interface) → `CryptoKey` (`key.type === 'secret'`) or `Uint8Array` for HMAC secrets
- `Jwk.SigningKey` (type) → `CryptoKey | Uint8Array` (private key, or HMAC secret)
- `Jwk.VerificationKey` (type) → `CryptoKey | Uint8Array` (public key, or HMAC secret), or a key-set function
- `Jwk.KeyPair` (interface) → `CryptoKeyPair`-like `{ publicKey: CryptoKey; privateKey: CryptoKey }` as returned by `generateKeyPair`

**Not ours to ship; write or use this instead** (`out-of-scope`, 21)

- `Jwk.PublicJwk` → `await importJWK(jwk, 'ES256')` rejects a malformed or mismatched JWK; for a syntax-only check, a validator such as `z.looseObject({ kty: z.enum(['RSA', 'EC', 'OKP']), kid: z.optional(z.string()) })`
- `Jwk.PublicJwk` (type) → `import type { JWK } from 'jose'` (or the lib type `JsonWebKey`)
- `Jwk.PrivateJwk` → `await importJWK(reveal(privateJwk), 'ES256')`
- `Jwk.PrivateJwk` (type) → `import type { JWK } from 'jose'`, held as `redacted(jwk)`
- `Jwk.SecretJwk` → `z.object({ kty: z.literal('oct'), k: z.string(), kid: z.optional(z.string()), alg: z.optional(z.string()) })`
- `Jwk.SecretJwk` (type) → `import type { JWK } from 'jose'` with `kty: 'oct'`
- `Jwk.GenerateKeyPairOptions` (interface) → `{ extractable: true, modulusLength: 3072 }` as the second argument of `generateKeyPair`
- `Jwk.generateKeyPair` → `const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true }); const jwk = { ...(await exportJWK(publicKey)), alg: 'ES256', use: 'sig', kid }`
- `Jwk.generateSecret` → `const key = await generateSecret('HS256', { extractable: true }); const jwk = redacted({ ...(await exportJWK(key)), alg: 'HS256', kid })`
- `Jwk.importPublic` → `const key = await importJWK(jwk, 'ES256')`
- `Jwk.importPrivate` → `const key = await importJWK(reveal(privateJwk), 'ES256')`
- `Jwk.importSpki` → `const key = await importSPKI(pem, 'ES256')`; DER bytes: `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])`
- `Jwk.importPkcs8` → `const key = await importPKCS8(reveal(pem), 'ES256')`; DER bytes: `crypto.subtle.importKey('pkcs8', der, alg, false, ['sign'])`
- `Jwk.importSecret` → `const key = await importJWK(reveal(secretJwk), 'HS256')`; from raw text `new TextEncoder().encode(reveal(secret))`
- `Jwk.exportPublic` → `const jwk = { ...(await exportJWK(publicKey)), alg: 'ES256', use: 'sig', kid }`
- `Jwk.exportPrivate` → `const jwk = redacted({ ...(await exportJWK(privateKey)), alg: 'ES256', use: 'sig', kid })`
- `Jwk.exportSpki` → `const pem = await exportSPKI(publicKey)`; DER: `new Uint8Array(await crypto.subtle.exportKey('spki', publicKey))`
- `Jwk.exportPkcs8` → `const pem = redacted(await exportPKCS8(privateKey))`; DER: `redacted(new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)))`
- `Jwk.ThumbprintInput` (type) → `JWK` (export a `CryptoKey` first with `exportJWK`)
- `Jwk.thumbprint` → `const kid = await calculateJwkThumbprint(jwk, 'sha256')`
- `Jwk.thumbprintUri` → `const uri = await calculateJwkThumbprintUri(jwk, 'sha256')`

**Provided or proposed by better-effect, or still open** (2)

- `Jwk.AsymmetricAlgorithm` → `const AsymmetricAlgorithm = z.enum(['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'])`, used as `decode(AsymmetricAlgorithm)(input)` (`package`)
- `Jwk.Algorithm` → `const JwsAlgorithm = z.enum(['HS256', 'HS384', 'HS512', 'RS256', 'ES256', 'EdDSA' /* … the ones you accept */])` (`package`)

## Use these instead

`Jwk.importPublic`: `crypto.subtle.importKey('jwk', …)` with the parameters filled in from the algorithm name. `jose` calls that `importJWK`.

- Nothing to install: `crypto.subtle.generateKey` / `importKey` / `exportKey` with `'jwk'`, `'spki'`, `'pkcs8'` (C17 `crypto/KeyFormat`) when no token is involved
- [jose](https://www.npmjs.com/package/jose): key generation, import and export in JWK, SPKI and PKCS#8, and thumbprints. Fits because: returns `CryptoKey`s, so keys are interchangeable with direct Web Crypto calls; zero dependencies.

## Notes and gaps

- Upstream binds one algorithm to each key object and rejects tokens whose `alg` differs. The same protection in `jose` is the `algorithms` allow-list on every verify call; the docs recipe must always show it.
- Where keys live: import once in `wire({ signingKey: () => importPKCS8(reveal(cfg.pem), 'ES256') })` and pass the `CryptoKey` in `deps`. Ops then declare `deps: { signingKey: CryptoKey }`.
- Validator snippets use valibot's `v.`; any Standard Schema validator works with `decode(schema)(input)`.

---
<!-- file: api/packages/effect/jose/Jwks.md -->

# packages/effect/jose/Jwks → better-effect

Upstream purpose: Key sets for verification: a schema and type for a set of public JWKs, a selection (algorithm plus optional key id), a service that resolves a selection to exactly one verification key, an implementation over a fixed key set, and one over a remote URL that fetches through the HTTP client with a response-size limit, a key-count limit, an optional filter, a time-to-live, a cooldown between refetches and a timeout.

Module disposition: out-of-scope → `createLocalJWKSet` and `createRemoteJWKSet` from the `jose` package; the resulting function is passed in `deps` and handed to `jwtVerify`

Package fate: see package summary (`jose/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `KeySet` | const | `out-of-scope` | `createLocalJWKSet(json)` throws `errors.JWKSInvalid` on a malformed set; `createRemoteJWKSet` validates what it fetches | No separate schema; unsupported keys in the set are skipped at selection time, as upstream does |
| `KeySet` | type | `out-of-scope` | `import type { JSONWebKeySet } from 'jose'`: `{ keys: JWK[] }` | RFC 7517 section 5 |
| `Selection` | interface | `out-of-scope` | The token's protected header: the resolver is called as `getKey(protectedHeader, token)` and matches `alg` and `kid` | You never build a selection by hand |
| `Jwks` | class | `core` | A function in `deps`: `deps: { jwks: ReturnType<typeof createRemoteJWKSet> }` | A dep is a typed field, not a tagged service (CC-03). In tests: `fakeDeps` or `createLocalJWKSet({ keys: [testJwk] })` |
| `makeLocal` | const | `out-of-scope` | `const jwks = createLocalJWKSet({ keys: [publicJwk] })` | Fails with `JWKSNoMatchingKey` / `JWKSMultipleMatchingKeys`, mapped by `toTokenFailure` |
| `layerLocal` | const | `not-needed` | `wire({ jwks: () => createLocalJWKSet(keySet) })` | No layers (CC-08); the composition root is `wire()` |
| `RemoteOptions` | interface | `out-of-scope` | `{ cacheMaxAge: 600_000, cooldownDuration: 30_000, timeoutDuration: 5_000, headers }` (milliseconds) as the second argument of `createRemoteJWKSet` | TTL, cooldown and timeout map one to one. Response-size limit, key-count limit and key filter have no option: supply a wrapped `fetch` through the `customFetch` symbol option when the issuer is not trusted |
| `makeRemote` | const | `out-of-scope` | `const jwks = createRemoteJWKSet(new URL('https://issuer.example/.well-known/jwks.json'), { cacheMaxAge: 600_000, cooldownDuration: 30_000 })` | Fetching, caching, cooldown and refetch-on-unknown-`kid` are inside the function. It uses the global `fetch`; no HTTP client service |
| `layerRemote` | const | `not-needed` | `wire({ jwks: () => createRemoteJWKSet(new URL(cfg.jwksUrl)) })` | No layers (CC-08); the composition root is `wire()`. One instance per process keeps its cache warm; on Lambda that is one per warm container (B-05) |

## You already have this

Fetch a JSON document, cache it, pick the key whose `kid` matches. As a service, a layer, and a second layer.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Jwks.layerLocal` → `wire({ jwks: () => createLocalJWKSet(keySet) })`
- `Jwks.layerRemote` → `wire({ jwks: () => createRemoteJWKSet(new URL(cfg.jwksUrl)) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 6)

- `Jwks.KeySet` → `createLocalJWKSet(json)` throws `errors.JWKSInvalid` on a malformed set; `createRemoteJWKSet` validates what it fetches
- `Jwks.KeySet` (type) → `import type { JSONWebKeySet } from 'jose'`: `{ keys: JWK[] }`
- `Jwks.Selection` (interface) → The token's protected header: the resolver is called as `getKey(protectedHeader, token)` and matches `alg` and `kid`
- `Jwks.makeLocal` → `const jwks = createLocalJWKSet({ keys: [publicJwk] })`
- `Jwks.RemoteOptions` (interface) → `{ cacheMaxAge: 600_000, cooldownDuration: 30_000, timeoutDuration: 5_000, headers }` (milliseconds) as the second argument of `createRemoteJWKSet`
- `Jwks.makeRemote` → `const jwks = createRemoteJWKSet(new URL('https://issuer.example/.well-known/jwks.json'), { cacheMaxAge: 600_000, cooldownDuration: 30_000 })`

**Provided or proposed by better-effect, or still open** (1)

- `Jwks.Jwks` → A function in `deps`: `deps: { jwks: ReturnType<typeof createRemoteJWKSet> }` (`core`)

## Use these instead

`Jwks.layerRemote`: an HTTP GET with a cache, promoted to architecture.

- Nothing to install: nothing for the selection logic; `fetch` is what the library uses underneath
- [jose](https://www.npmjs.com/package/jose): local and remote JWK sets with caching, cooldown and timeout. Fits because: returns a plain function you pass to `jwtVerify`; uses the platform `fetch`.
- [oauth4webapi](https://www.npmjs.com/package/oauth4webapi): OAuth 2 / OpenID Connect client flows, including discovery of the `jwks_uri`. Fits because: same author as `jose`, Web-standard APIs only, `AbortSignal` supported.
- [openid-client](https://www.npmjs.com/package/openid-client): higher-level OpenID Connect client on top of `oauth4webapi`. Fits because: promise API, runs on every target runtime.

## Notes and gaps

- Not routed through `@better-effect/cache` `memo`: the library's own cache knows about `kid` misses and cooldown, which a generic TTL memo does not.
- Fake-clock tests: `createRemoteJWKSet` reads the real clock for its cache. Tests that need expiry should use `createLocalJWKSet` with a test key, and control token time through `currentDate` on `jwtVerify` (see `jose/Jwt#verify`).
- The three options without an equivalent (maximum response bytes, maximum number of keys, key filter) are defensive limits against a hostile issuer. They are listed here so nobody loses them silently; with a trusted issuer URL from configuration they are rarely needed.

---
<!-- file: api/packages/effect/jose/Jws.md -->

# packages/effect/jose/Jws → better-effect

Upstream purpose: Compact JWS: a schema and type for the protected header, the header fields a caller may set, a parse function that splits a token without verifying it, signing with a key bound to an algorithm (HMAC or asymmetric), verification with a key, and verification with a public key resolved from the key-set service under an algorithm allow-list. Type helpers say which crypto service each key type needs.

Module disposition: out-of-scope → `CompactSign`, `compactVerify` and `decodeProtectedHeader` from the `jose` package, verification lifted with `airlock`

Package fate: see package summary (`jose/index`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProtectedHeader` | const | `out-of-scope` | Nothing to validate by hand: `compactVerify` checks the header (`alg`, `crit`, `b64`) and returns it as `protectedHeader` | Extra application-specific header members: validate with `decode(MyHeader)(protectedHeader)` after verification |
| `ProtectedHeader` | type | `out-of-scope` | `import type { CompactJWSHeaderParameters } from 'jose'` | `{ alg, kid?, typ?, cty?, … }` |
| `Header` | interface | `out-of-scope` | The argument of `.setProtectedHeader({ alg: 'ES256', kid, typ, cty })` | You name `alg`; upstream derives it from the key object |
| `Verified` | interface | `out-of-scope` | `import type { CompactVerifyResult } from 'jose'`: `{ payload: Uint8Array, protectedHeader }` | Returned only when the signature is valid |
| `VerifyWithKeySetOptions` | interface | `out-of-scope` | `{ algorithms: ['ES256', 'EdDSA'] }` as the third argument of `compactVerify` | The allow-list is an option on every verify call, not only the key-set one |
| `Requirements` | type | `not-needed` | Nothing to declare: `deps` lists the key (or key-set function), not a crypto service | No services to require: `jose` calls Web Crypto (`globalThis.crypto`) itself, on every target runtime (C-02) |
| `KeyRequirements` | type | `not-needed` | Nothing to declare | No services to require: `jose` calls Web Crypto (`globalThis.crypto`) itself, on every target runtime (C-02). The conditional type exists to pick between two services by key type |
| `parse` | const | `out-of-scope` | `const header = decodeProtectedHeader(token); const payload = base64url.decode(token.split('.')[1]!)` | Unverified: use it only to route (pick a tenant or key), never to trust. `base64url` is exported by `jose` |
| `sign` | const | `out-of-scope` | `const token = await new CompactSign(payload).setProtectedHeader({ alg: 'ES256', kid }).sign(deps.signingKey)` | Signing with your own key cannot fail in a way a caller can handle, so no `airlock`: a rejection is a defect (DL-27) |
| `verify` | const | `out-of-scope` | `const { payload } = await use(airlock({ classify: toTokenFailure })(() => compactVerify(token, key, { algorithms: ['ES256'] })))` | `toTokenFailure` is the app-owned mapper shown in `jose/JoseError`. Failure is `TokenRejected` |
| `verifyWithKeySet` | const | `out-of-scope` | `const { payload, protectedHeader } = await use(airlock({ classify: toTokenFailure })(() => compactVerify(token, deps.jwks, { algorithms: ['ES256'] })))` | `deps.jwks` comes from `createRemoteJWKSet` / `createLocalJWKSet`. Failure is `TokenRejected \| KeysUnavailable` |

## You already have this

Sign bytes, get three dot-separated segments. The types that track which crypto service a key needs are longer than the signing code.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Jws.Requirements` (type) → Nothing to declare: `deps` lists the key (or key-set function), not a crypto service
- `Jws.KeyRequirements` (type) → Nothing to declare

**Not ours to ship; write or use this instead** (`out-of-scope`, 9)

- `Jws.ProtectedHeader` → Nothing to validate by hand: `compactVerify` checks the header (`alg`, `crit`, `b64`) and returns it as `protectedHeader`
- `Jws.ProtectedHeader` (type) → `import type { CompactJWSHeaderParameters } from 'jose'`
- `Jws.Header` (interface) → The argument of `.setProtectedHeader({ alg: 'ES256', kid, typ, cty })`
- `Jws.Verified` (interface) → `import type { CompactVerifyResult } from 'jose'`: `{ payload: Uint8Array, protectedHeader }`
- `Jws.VerifyWithKeySetOptions` (interface) → `{ algorithms: ['ES256', 'EdDSA'] }` as the third argument of `compactVerify`
- `Jws.parse` → `const header = decodeProtectedHeader(token); const payload = base64url.decode(token.split('.')[1]!)`
- `Jws.sign` → `const token = await new CompactSign(payload).setProtectedHeader({ alg: 'ES256', kid }).sign(deps.signingKey)`
- `Jws.verify` → `const { payload } = await use(airlock({ classify: toTokenFailure })(() => compactVerify(token, key, { algorithms: ['ES256'] })))`
- `Jws.verifyWithKeySet` → `const { payload, protectedHeader } = await use(airlock({ classify: toTokenFailure })(() => compactVerify(token, deps.jwks, { algorithms: ['ES256'] })))`

## Use these instead

`Jws.KeyRequirements`: a conditional type that tells the compiler HMAC keys need the HMAC service. `crypto.subtle` worked that out from the key.

- Nothing to install: for raw signatures without the token format: `crypto.subtle.sign` / `verify` (C17 `crypto/Signature`, `crypto/Mac`)
- [jose](https://www.npmjs.com/package/jose): JWS in compact, flattened and general form, with detached and unencoded payloads. Fits because: one promise per operation, `CryptoKey` in, `Uint8Array` out.

## Notes and gaps

- Upstream returns the signed token wrapped as a redacted string. Wrap it yourself (`redacted(token)`) if it is a bearer credential that passes through logging code; a signed public document needs no wrapper.
- Verification can be cancelled only between steps: Web Crypto calls do not take an `AbortSignal`. The remote key fetch inside `createRemoteJWKSet` has its own `timeoutDuration`. Wrap the op in `timeout` from `@better-effect/core` for an overall bound.

---
<!-- file: api/packages/effect/jose/Jwt.md -->

# packages/effect/jose/Jwt → better-effect

Upstream purpose: JWTs on top of JWS and JWE: a schema and type for the registered claims, a validation policy (issuer, audience, subject, `typ`, clock tolerance, maximum age, required claims), sign and verify functions that encode and decode application claims with a schema, verification against a key set, encrypted JWTs with direct A256GCM, and a decoder that reads header and claims without verifying.

Module disposition: out-of-scope → `SignJWT`, `jwtVerify`, `EncryptJWT`, `jwtDecrypt` and `decodeJwt` from the `jose` package; application claims validated with `decode(schema)(payload)` from `@better-effect/schema`; time taken from the op's ambient `now()`

Package fate: see package summary (`jose/index`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RegisteredClaims` | const | `package` | `const RegisteredClaims = z.object({ iss: z.optional(z.string()), sub: z.optional(z.string()), aud: z.optional(z.union([z.string(), z.array(z.string())])), exp: z.optional(z.number()), nbf: z.optional(z.number()), iat: z.optional(z.number()), jti: z.optional(z.string()) })` | Rarely needed: `jwtVerify` type-checks and validates these itself. Valibot spelling; any Standard Schema validator works |
| `RegisteredClaims` | type | `out-of-scope` | `import type { JWTPayload } from 'jose'` | The seven registered claims plus an index signature for yours |
| `VerifyOptions` | interface | `out-of-scope` | `import type { JWTVerifyOptions } from 'jose'`: `{ issuer, audience, subject, typ, clockTolerance: 5, maxTokenAge: '10m', requiredClaims: ['exp', 'sub'], algorithms: ['ES256'], currentDate }` | `clockTolerance` and `maxTokenAge` are seconds or a string such as `'10m'`; better-effect's millisecond convention does not apply to third-party options |
| `VerifyWithKeySetOptions` | interface | `out-of-scope` | The same `JWTVerifyOptions`; `algorithms` is part of it | One options type whether the key is a `CryptoKey` or a key-set function |
| `Verified` | interface | `out-of-scope` | `{ payload, protectedHeader }` from `jwtVerify`, then `const claims = await use(decode(Claims)(payload))` | `payload` holds registered and application claims together; `decode` narrows it to your type |
| `Decrypted` | interface | `out-of-scope` | `import type { JWTDecryptResult } from 'jose'`: `{ payload, protectedHeader }` | Same shape as the verified case |
| `Unverified` | interface | `out-of-scope` | `{ header: decodeProtectedHeader(token), claims: decodeJwt(token) }` | For routing and debugging only |
| `JwtError` | type | `core` | `TokenRejected \| KeysUnavailable \| ParseError` in the op's declared `errors` | `ParseError` from `@better-effect/schema` when the claims do not match your schema; the other two from `jose/JoseError` |
| `sign` | const | `out-of-scope` | `const token = await new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'ES256', kid }).setIssuer(iss).setAudience(aud).setIssuedAt(new Date(now())).setExpirationTime(new Date(+new Date(now()) + 300_000)).sign(deps.signingKey)` | Pass absolute `Date`s computed from the ambient clock (CC-04): a relative string such as `'5m'` is counted from the real system clock, which `fakeClock` does not control. Claims are a plain JSON object; encoding them through a schema is the existing Q-C08-11 (schema encode direction) |
| `verify` | const | `out-of-scope` | `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtVerify(token, key, { issuer, audience, algorithms: ['ES256'], currentDate: new Date(now()) }))); const claims = await use(decode(Claims)(payload))` | `currentDate` from the ambient clock makes expiry testable with `fakeClock` (DL-08). `toTokenFailure` is the app-owned mapper shown in `jose/JoseError` |
| `verifyWithKeySet` | const | `out-of-scope` | `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtVerify(token, deps.jwks, { issuer, audience, algorithms: ['ES256'], currentDate: new Date(now()) })))` | The typical API-server case. Declared errors: `TokenRejected \| KeysUnavailable \| ParseError` |
| `encrypt` | const | `out-of-scope` | `const token = await new EncryptJWT({ sid }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setExpirationTime('1h').encrypt(deps.sessionKey)` | Opaque session tokens. The key is a 256-bit `CryptoKey` or `Uint8Array` |
| `decrypt` | const | `out-of-scope` | `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtDecrypt(token, deps.sessionKey, { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'], currentDate: new Date(now()) })))` | Claim policy options are the same as for `jwtVerify`; a key function `(header) => key` is accepted too |
| `decodeUnverified` | const | `out-of-scope` | `const claims = decodeJwt(token); const header = decodeProtectedHeader(token)` | Throws `JWTInvalid` on malformed input; never an authentication decision |

## You already have this

The most re-implemented format in backend history, re-implemented. The reference library is one import away.

**Not ours to ship; write or use this instead** (`out-of-scope`, 12)

- `Jwt.RegisteredClaims` (type) → `import type { JWTPayload } from 'jose'`
- `Jwt.VerifyOptions` (interface) → `import type { JWTVerifyOptions } from 'jose'`: `{ issuer, audience, subject, typ, clockTolerance: 5, maxTokenAge: '10m', requiredClaims: ['exp', 'sub'], algorithms: ['ES256'], currentDate }`
- `Jwt.VerifyWithKeySetOptions` (interface) → The same `JWTVerifyOptions`; `algorithms` is part of it
- `Jwt.Verified` (interface) → `{ payload, protectedHeader }` from `jwtVerify`, then `const claims = await use(decode(Claims)(payload))`
- `Jwt.Decrypted` (interface) → `import type { JWTDecryptResult } from 'jose'`: `{ payload, protectedHeader }`
- `Jwt.Unverified` (interface) → `{ header: decodeProtectedHeader(token), claims: decodeJwt(token) }`
- `Jwt.sign` → `const token = await new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'ES256', kid }).setIssuer(iss).setAudience(aud).setIssuedAt(new Date(now())).setExpirationTime(new Date(+new Date(now()) + 300_000)).sign(deps.signingKey)`
- `Jwt.verify` → `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtVerify(token, key, { issuer, audience, algorithms: ['ES256'], currentDate: new Date(now()) }))); const claims = await use(decode(Claims)(payload))`
- `Jwt.verifyWithKeySet` → `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtVerify(token, deps.jwks, { issuer, audience, algorithms: ['ES256'], currentDate: new Date(now()) })))`
- `Jwt.encrypt` → `const token = await new EncryptJWT({ sid }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setExpirationTime('1h').encrypt(deps.sessionKey)`
- `Jwt.decrypt` → `const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtDecrypt(token, deps.sessionKey, { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'], currentDate: new Date(now()) })))`
- `Jwt.decodeUnverified` → `const claims = decodeJwt(token); const header = decodeProtectedHeader(token)`

**Provided or proposed by better-effect, or still open** (2)

- `Jwt.RegisteredClaims` → `const RegisteredClaims = z.object({ iss: z.optional(z.string()), sub: z.optional(z.string()), aud: z.optional(z.union([z.string(), z.array(z.string())])), exp: z.optional(z.number()), nbf: z.optional(z.number()), iat: z.optional(z.number()), jti: z.optional(z.string()) })` (`package`)
- `Jwt.JwtError` (type) → `TokenRejected | KeysUnavailable | ParseError` in the op's declared `errors` (`core`)

## Use these instead

`Jwt.verify`: correct, careful, and already published under a four-letter package name.

- Nothing to install: nothing; do not hand-roll JWT validation on top of `crypto.subtle`
- [jose](https://www.npmjs.com/package/jose): sign, verify, encrypt and decrypt JWTs with full claim validation. Fits because: Web Crypto underneath, `currentDate` option for deterministic tests, zero dependencies.
- [oauth4webapi](https://www.npmjs.com/package/oauth4webapi): validating tokens as part of OAuth 2 / OpenID Connect flows. Fits because: when the JWT comes from an identity provider, the protocol checks matter as much as the signature.
- [jwt-decode](https://www.npmjs.com/package/jwt-decode): browser-side reading of claims without verification. Fits because: tiny, for UI code that only displays what the server already verified.

## Notes and gaps

- `new Date(now())` is written so that it works whether the ambient `now()` returns epoch milliseconds or a `Date`. The exact return type of `now()` is fixed by `@better-effect/core` (CC-04), not by this batch.
- A complete bearer-auth op for the docs recipe: `const authenticate = (token: string) => op<{ errors: TokenRejected | KeysUnavailable | ParseError; deps: { jwks: ReturnType<typeof createRemoteJWKSet> } }>('authenticate')(async ({ use, deps, now }) => { const { payload } = await use(airlock({ classify: toTokenFailure })(() => jwtVerify(token, deps.jwks, { issuer, audience, algorithms: ['ES256'], currentDate: new Date(now()) }))); return use(decode(Claims)(payload)) })`. In Hono it runs inside `createMiddleware` through the recipe (C21 `HttpApiMiddleware`, Q-C21-01).
- Retry: `retry(authenticate(token), { times: 2, retryOnError: 'KeysUnavailable' })` from `@better-effect/schedule` covers a flaky key endpoint without retrying rejected tokens.
- Upstream takes the claims schema as the first argument of every function and so couples token handling to its schema library. Here the two steps are separate lines: the library authenticates, `decode` validates.

---
<!-- file: api/packages/effect/jose/index.md -->

# packages/effect/jose/index → better-effect

Upstream purpose: Barrel of the `effect/jose` subpath: re-exports the six JOSE modules (errors, JWE, JWK, JWKS, JWS, JWT) as namespaces. Together they implement signed and encrypted tokens and key handling on top of upstream's crypto services.

Module disposition: out-of-scope → the `jose` npm package called from op bodies, with `airlock` + `NamedError` for rejected tokens and `decode` from `@better-effect/schema` for claims; no `@better-effect/jose` package

Package fate: out of scope (the `effect/jose` subpath of the `effect` package). Token formats are a product area with a mature, audited, zero-dependency reference implementation (`jose`) that already runs on Web Crypto on every target runtime (C-02, DL-03); G2 lists no JOSE recipe and none is needed because every call is one promise. better-effect contributes only what it already has: `airlock` and `NamedError` for failures (`@better-effect/core`), `decode` for claims (`@better-effect/schema`), `redacted`/`reveal` for secrets (`@better-effect/config`), `wire` for keys and key sets (`@better-effect/wire`), ambient `now()` for token time, `retry` for the key endpoint (`@better-effect/schedule`). Docs page suggestion: "Tokens (JWT, JWS, JWE, JWKS): bring `jose`"

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JoseError` | namespace-re-export | `core` | `type TokenFailure = TokenRejected \| KeysUnavailable` (app-defined `NamedError`), produced by `toTokenFailure` | See `jose/JoseError` |
| `Jwe` | namespace-re-export | `out-of-scope` | `new CompactEncrypt(bytes).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).encrypt(key)` / `compactDecrypt(token, key)` | See `jose/Jwe` |
| `Jwk` | namespace-re-export | `out-of-scope` | `importJWK`, `importSPKI`, `importPKCS8`, `exportJWK`, `generateKeyPair`, `calculateJwkThumbprint` from `jose` | See `jose/Jwk` |
| `Jwks` | namespace-re-export | `out-of-scope` | `createRemoteJWKSet(new URL(jwksUrl))` / `createLocalJWKSet({ keys })`, held in `deps` | See `jose/Jwks` |
| `Jws` | namespace-re-export | `out-of-scope` | `new CompactSign(bytes).setProtectedHeader({ alg }).sign(key)` / `compactVerify(token, key, { algorithms })` | See `jose/Jws` |
| `Jwt` | namespace-re-export | `out-of-scope` | `new SignJWT(claims).setProtectedHeader({ alg }).sign(key)` / `jwtVerify(token, keyOrJwks, { issuer, audience, algorithms })` | See `jose/Jwt` |

## You already have this

JOSE, rebuilt on a crypto layer that was rebuilt on Web Crypto. The original stack is one `npm install` shorter.

**Not ours to ship; write or use this instead** (`out-of-scope`, 5)

- `index.Jwe` → `new CompactEncrypt(bytes).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).encrypt(key)` / `compactDecrypt(token, key)`
- `index.Jwk` → `importJWK`, `importSPKI`, `importPKCS8`, `exportJWK`, `generateKeyPair`, `calculateJwkThumbprint` from `jose`
- `index.Jwks` → `createRemoteJWKSet(new URL(jwksUrl))` / `createLocalJWKSet({ keys })`, held in `deps`
- `index.Jws` → `new CompactSign(bytes).setProtectedHeader({ alg }).sign(key)` / `compactVerify(token, key, { algorithms })`
- `index.Jwt` → `new SignJWT(claims).setProtectedHeader({ alg }).sign(key)` / `jwtVerify(token, keyOrJwks, { issuer, audience, algorithms })`

**Provided or proposed by better-effect, or still open** (1)

- `index.JoseError` → `type TokenFailure = TokenRejected | KeysUnavailable` (app-defined `NamedError`), produced by `toTokenFailure` (`core`)

## Use these instead

`effect/jose`: named after the library it replaces. Use the one it is named after.

- Nothing to install: Web Crypto underneath; nothing to install for raw signatures and encryption (C17 `crypto/*`)
- [jose](https://www.npmjs.com/package/jose): JWT, JWS, JWE, JWK and JWKS. Fits because: promise API, `CryptoKey`s, zero dependencies, Node, Bun, Deno, browsers and Workers.
- [oauth4webapi](https://www.npmjs.com/package/oauth4webapi): OAuth 2 and OpenID Connect client flows. Fits because: Web-standard `fetch` and `AbortSignal`, same author as `jose`.
- [openid-client](https://www.npmjs.com/package/openid-client): a higher-level OpenID Connect relying-party client. Fits because: builds on the two above; nothing framework-specific.

## Notes and gaps

- Package fate recorded on this row: out of scope, with a recipe. All 94 exports of the seven jose modules have their own rows.
- Consistent with C17 (`effect/crypto`: use the platform) and C21 (`HttpApiSecurity` and `HttpApiMiddleware` already list `jose` for bearer tokens).
- No new proposal and no new open question from this package. The recipe-side question of where an authentication op plugs into a route is the existing Q-C21-01.

---
<!-- file: api/packages/effect/net/AddressResolver.md -->

# packages/effect/net/AddressResolver → better-effect

Upstream purpose: A service that turns an endpoint into one or more concrete socket addresses: Unix paths and numeric addresses pass through (checked against a requested family), IPv6 literals with a named zone get their scope id from a lookup function, and host names go through the DNS service, dropping link-local IPv6 results whose scope cannot be known.

Module disposition: platform → `net.connect({ host, port, signal })` resolves names itself (with Happy Eyeballs); when you need the list, `lookup(host, { all: true })` from `node:dns/promises`

Package fate: see package summary (`net/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AddressResolver` | class | `platform` | `const addrs = isIP(host) ? [{ host, port }] : (await lookup(host, { all: true, family })).map((a) => ({ host: a.address, port }))` | `lookup` from `node:dns/promises`, `isIP` from `node:net`. Most code never needs this: pass the name to `net.connect`, `fetch` or the database driver. No service tags or class-expression services (CC-03, C-07) |
| `ResolveOptions` | interface | `platform` | `{ family: 4 }` or `{ family: 6 }` in the `lookup` options | `0` (default) returns both families |
| `ScopeIdLookup` | type | `platform` | `os.networkInterfaces()[name]?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid` | Node socket APIs also accept the zone by name (`'fe80::1%eth0'`), so the numeric id is rarely needed |
| `MakeOptions` | interface | `not-needed` | Nothing to configure: the operating system resolves zone names when you pass `'fe80::1%eth0'` as `host` | The option injects the scope lookup; there is no resolver object to configure |
| `make` | const | `platform` | `const resolveAll = async (host: string, port: number) => isIP(host) ? [{ host, port }] : (await lookup(host, { all: true })).filter((a) => !a.address.toLowerCase().startsWith('fe80:')).map((a) => ({ host: a.address, port }))` | The filter reproduces upstream's rule of dropping link-local IPv6 answers. Lift with `airlock({ classify: toDnsError(host) })(() => resolveAll(host, port))` (`net/Dns#DnsError`) |
| `layer` | const | `not-needed` | Nothing to wire; where a test must control resolution, put the function in deps: `deps: { lookup: typeof lookup }` | No layers (CC-08); the composition root is `wire()` |

## You already have this

A service that calls DNS when the host is a name and does not when it is an address. `net.connect` has been making that call since 2009.

**Already in the language or runtime** (`platform`, 4)

- `AddressResolver.AddressResolver` → `const addrs = isIP(host) ? [{ host, port }] : (await lookup(host, { all: true, family })).map((a) => ({ host: a.address, port }))`
- `AddressResolver.ResolveOptions` (interface) → `{ family: 4 }` or `{ family: 6 }` in the `lookup` options
- `AddressResolver.ScopeIdLookup` (type) → `os.networkInterfaces()[name]?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid`
- `AddressResolver.make` → `const resolveAll = async (host: string, port: number) => isIP(host) ? [{ host, port }] : (await lookup(host, { all: true })).filter((a) => !a.address.toLowerCase().startsWith('fe80:')).map((a) => ({ host: a.address, port }))`

**The concept is gone; write this instead** (`not-needed`, 2)

- `AddressResolver.MakeOptions` (interface) → Nothing to configure: the operating system resolves zone names when you pass `'fe80::1%eth0'` as `host`
- `AddressResolver.layer` → Nothing to wire; where a test must control resolution, put the function in deps: `deps: { lookup: typeof lookup }`

## Use these instead

`AddressResolver.layer`: dependency injection for `getaddrinfo`.

- Nothing to install: `net.connect` / `tls.connect` / `fetch` resolve host names themselves; `lookup` from `node:dns/promises`; `os.networkInterfaces()`
- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): a caching drop-in for `dns.lookup`, pluggable into `http.Agent` and `net.connect`. Fits because: same callback/promise signature as the built-in, so nothing else changes.
- [request-filtering-agent](https://www.npmjs.com/package/request-filtering-agent): an HTTP agent that refuses connections to private and loopback addresses after resolution (SSRF defence). Fits because: does the resolve-then-check step at the only safe place, the socket connect.

## Notes and gaps

- Happy Eyeballs: `net.connect` tries the returned addresses in order with `autoSelectFamily` (default on since Node 20). A hand-made resolve-then-connect loop loses that.
- SSRF checks must run on the resolved address at connect time, not on the host name beforehand (DNS rebinding). That is what the second pick does; see also `net/NetAddress#isPrivate`.
- Edge runtimes without sockets have nothing to resolve to: `fetch` takes the host name.

---
<!-- file: api/packages/effect/net/Dns.md -->

# packages/effect/net/Dns → better-effect

Upstream purpose: DNS as a service: twelve record types as tagged values (A, AAAA, CAA, CNAME, MX, NAPTR, NS, PTR, SOA, SRV, TLSA, TXT) with constructors, guards and a presentation-format printer; helpers for reverse-lookup names and name-server addresses; one error type with a normalized reason; a service with address lookup, record queries and reverse lookup; a constructor from platform resolver functions; and a static in-memory resolver for tests.

Module disposition: platform → `node:dns/promises` (`lookup`, `resolve*`, `reverse`, `Resolver`), lifted with `airlock` into a `NamedError` `DnsError` built by `toDnsError(hostname)`; DNS-over-HTTPS through `fetch` where there is no resolver

Package fate: see package summary (`net/index`)

## Exports (33)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `A` | interface | `platform` | `await resolve4(name)` → `string[]` | With `{ ttl: true }`: `{ address, ttl }[]` |
| `Aaaa` | interface | `platform` | `await resolve6(name)` → `string[]` | With `{ ttl: true }`: `{ address, ttl }[]` |
| `Caa` | interface | `platform` | `await resolveCaa(name)` → `{ critical: number; issue?: string; issuewild?: string; iodef?: string }[]` | `CaaRecord` in `node:dns`; the tag is the property name |
| `Cname` | interface | `platform` | `await resolveCname(name)` → `string[]` | Canonical names |
| `Mx` | interface | `platform` | `await resolveMx(name)` → `{ priority: number; exchange: string }[]` | `MxRecord`; sort with `toSorted((a, b) => a.priority - b.priority)` |
| `Naptr` | interface | `platform` | `await resolveNaptr(name)` → `{ flags, service, regexp, replacement, order, preference }[]` | `NaptrRecord` |
| `Ns` | interface | `platform` | `await resolveNs(name)` → `string[]` | Name-server host names |
| `Ptr` | interface | `platform` | `await resolvePtr(name)` → `string[]` | For the common reverse lookup use `reverse(ip)` |
| `Soa` | interface | `platform` | `await resolveSoa(name)` → `{ nsname, hostmaster, serial, refresh, retry, expire, minttl }` | `SoaRecord`; the intervals are seconds as numbers (upstream wraps them as durations) |
| `Srv` | interface | `platform` | `await resolveSrv(name)` → `{ priority: number; weight: number; port: number; name: string }[]` | `SrvRecord` |
| `Tlsa` | interface | `platform` | `await resolveTlsa(name)` → `{ certUsage, selector, match, data: ArrayBuffer }[]` | Node 22.15+ / 23.9+; older runtimes need a DNS-over-HTTPS query |
| `Txt` | interface | `platform` | `await resolveTxt(name)` → `string[][]` | One inner array per record, one string per chunk; `chunks.join('')` gives the text |
| `DnsRecord` | type | `platform` | `AnyRecord` from `node:dns` (what `resolveAny` returns): a union discriminated by `type` | Plain objects; `type` is the discriminant here because the shape is Node's, not ours |
| `RecordType` | type | `platform` | `type RecordType = 'A' \| 'AAAA' \| 'CAA' \| 'CNAME' \| 'MX' \| 'NAPTR' \| 'NS' \| 'PTR' \| 'SOA' \| 'SRV' \| 'TLSA' \| 'TXT'` | The `rrtype` argument of `resolve(name, rrtype)` |
| `RecordFor` | type | `platform` | The overloads of `resolve(name, 'MX')` in `@types/node` already return the matching record type | No mapped type to write |
| `RecordFields` | type | `not-needed` | Nothing to write: records are plain objects without a brand to strip | The helper removes upstream's tag and brand from a record type |
| `recordTypes` | const | `platform` | `const RECORD_TYPES = ['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NAPTR', 'NS', 'PTR', 'SOA', 'SRV', 'TLSA', 'TXT'] as const` | An array literal |
| `isRecordType` | const | `platform` | `(RECORD_TYPES as readonly string[]).includes(x)` | `Array.prototype.includes` |
| `isDnsRecord` | const | `not-needed` | Nothing to check: the value came from `resolve*` and is typed | Brand checks exist because upstream records are opaque; a result of a typed call needs none |
| `makeRecord` | const | `platform` | `const mx = { priority: 10, exchange: 'mail.example.com' }` | An object literal; records are only built by hand in tests |
| `makeRecordUnsafe` | const | `platform` | `const mx = { priority: 10, exchange: 'mail.example.com' }` | Same literal; there is no checked/unchecked pair |
| `formatRecord` | const | `platform` | `'MX ' + r.priority + ' ' + r.exchange`; `'SRV ' + [r.priority, r.weight, r.port, r.name].join(' ')`; `'TXT ' + chunks.map((c) => JSON.stringify(c)).join(' ')` | Presentation format is string concatenation per type; write the one you print |
| `reverseName` | const | `platform` | `await reverse(ip)` does the whole lookup. The name itself: `ip.split('.').reverse().join('.') + '.in-addr.arpa'`; IPv6: `ipaddr.parse(ip).toFixedLengthString().replaceAll(':', '').split('').reverse().join('.') + '.ip6.arpa'` | `ipaddr` is the default export of `ipaddr.js`. Only needed when you build PTR queries or zone files yourself |
| `nameServerFromString` | const | `platform` | `resolver.setServers(['1.1.1.1', '[2001:4860:4860::8888]:5353'])` | `Resolver.setServers` parses `ip`, `ip:port` and `[ipv6]:port` itself and throws on bad input |
| `nameServerFromInput` | const | `platform` | `const resolver = new Resolver({ timeout: 2000, tries: 2 }); resolver.setServers(servers)` | Strings in, nothing to convert |
| `DnsErrorReason` | type | `platform` | The `code` of the rejected error: `'ENOTFOUND'`, `'ENODATA'`, `'ETIMEOUT'`, `'ESERVFAIL'`, `'EREFUSED'`, `'EBADNAME'`, `'EBADRESP'`, … (constants `dns.NOTFOUND`, `dns.TIMEOUT`, …) | Node already normalizes resolver errors into string codes |
| `DnsError` | class | `core` | `class DnsError extends NamedError('DnsError')<{ kind: DnsErrorKind; code?: string; hostname: string; cause: unknown }> {}` with the curried classifier `toDnsError(hostname)(cause)` | Used as `await use(airlock({ classify: toDnsError(name) })(() => resolveMx(name)))`. `kind` is `NotFound`, `Timeout`, `Refused`, `Temporary` or `Unknown`; the platform's own `code` stays beside it (the full definition, with `NODE_DNS_ERROR_KIND` and `readNodeDnsCode`, is the example on `platform/node-shared/NodeDns`). Which codes are worth retrying (`ETIMEOUT`, `ESERVFAIL`) is decided in the `retry` options of `@better-effect/schedule`, not on the error (C20 convention) |
| `LookupOptions` | interface | `platform` | `{ family: 4 \| 6 \| 0, all: true, order: 'verbatim' }` (`LookupOptions` in `node:dns`) | `all: true` returns every address |
| `Dns` | class | `platform` | `import { lookup, resolve, reverse } from 'node:dns/promises'`; in an op's spec only where tests substitute it: `deps: { lookup: typeof lookup }` | `lookup` asks the operating system (hosts file, mDNS, search domains); `resolve*` speak DNS to the configured servers. No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `platform` | `const dns = { lookup, resolve, reverse }`, or a `new Resolver()` instance, which has the same methods plus `setServers` and `cancel` | An object with three functions is the service |
| `StaticZone` | interface | `platform` | `const zone: Record<string, string[]> = { 'db.internal': ['10.0.0.5'] }` | Test data as a record |
| `makeStatic` | const | `platform` | `const lookupFake = async (host: string) => { const found = zone[host]; if (!found) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return found.map((address) => ({ address, family: isIP(address) })) }` | Pass it as the `lookup` dep in tests (`fakeDeps` from `@better-effect/test`, or a literal deps object) |
| `layerStatic` | const | `not-needed` | `await run(op, { lookup: lookupFake })` | No layers (CC-08); the composition root is `wire()`. The fake is a deps field |

## You already have this

Twelve record types, re-declared as tagged classes, so that `resolveMx` can return something with a `name`.

**Already in the language or runtime** (`platform`, 29)

- `Dns.A` (interface) → `await resolve4(name)` → `string[]`
- `Dns.Aaaa` (interface) → `await resolve6(name)` → `string[]`
- `Dns.Caa` (interface) → `await resolveCaa(name)` → `{ critical: number; issue?: string; issuewild?: string; iodef?: string }[]`
- `Dns.Cname` (interface) → `await resolveCname(name)` → `string[]`
- `Dns.Mx` (interface) → `await resolveMx(name)` → `{ priority: number; exchange: string }[]`
- `Dns.Naptr` (interface) → `await resolveNaptr(name)` → `{ flags, service, regexp, replacement, order, preference }[]`
- `Dns.Ns` (interface) → `await resolveNs(name)` → `string[]`
- `Dns.Ptr` (interface) → `await resolvePtr(name)` → `string[]`
- `Dns.Soa` (interface) → `await resolveSoa(name)` → `{ nsname, hostmaster, serial, refresh, retry, expire, minttl }`
- `Dns.Srv` (interface) → `await resolveSrv(name)` → `{ priority: number; weight: number; port: number; name: string }[]`
- `Dns.Tlsa` (interface) → `await resolveTlsa(name)` → `{ certUsage, selector, match, data: ArrayBuffer }[]`
- `Dns.Txt` (interface) → `await resolveTxt(name)` → `string[][]`
- `Dns.DnsRecord` (type) → `AnyRecord` from `node:dns` (what `resolveAny` returns): a union discriminated by `type`
- `Dns.RecordType` (type) → `type RecordType = 'A' | 'AAAA' | 'CAA' | 'CNAME' | 'MX' | 'NAPTR' | 'NS' | 'PTR' | 'SOA' | 'SRV' | 'TLSA' | 'TXT'`
- `Dns.RecordFor` (type) → The overloads of `resolve(name, 'MX')` in `@types/node` already return the matching record type
- `Dns.recordTypes` → `const RECORD_TYPES = ['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NAPTR', 'NS', 'PTR', 'SOA', 'SRV', 'TLSA', 'TXT'] as const`
- `Dns.isRecordType` → `(RECORD_TYPES as readonly string[]).includes(x)`
- `Dns.makeRecord` → `const mx = { priority: 10, exchange: 'mail.example.com' }`
- `Dns.makeRecordUnsafe` → `const mx = { priority: 10, exchange: 'mail.example.com' }`
- `Dns.formatRecord` → `'MX ' + r.priority + ' ' + r.exchange`; `'SRV ' + [r.priority, r.weight, r.port, r.name].join(' ')`; `'TXT ' + chunks.map((c) => JSON.stringify(c)).join(' ')`
- `Dns.reverseName` → `await reverse(ip)` does the whole lookup. The name itself: `ip.split('.').reverse().join('.') + '.in-addr.arpa'`; IPv6: `ipaddr.parse(ip).toFixedLengthString().replaceAll(':', '').split('').reverse().join('.') + '.ip6.arpa'`
- `Dns.nameServerFromString` → `resolver.setServers(['1.1.1.1', '[2001:4860:4860::8888]:5353'])`
- `Dns.nameServerFromInput` → `const resolver = new Resolver({ timeout: 2000, tries: 2 }); resolver.setServers(servers)`
- `Dns.DnsErrorReason` (type) → The `code` of the rejected error: `'ENOTFOUND'`, `'ENODATA'`, `'ETIMEOUT'`, `'ESERVFAIL'`, `'EREFUSED'`, `'EBADNAME'`, `'EBADRESP'`, … (constants `dns.NOTFOUND`, `dns.TIMEOUT`, …)
- `Dns.LookupOptions` (interface) → `{ family: 4 | 6 | 0, all: true, order: 'verbatim' }` (`LookupOptions` in `node:dns`)
- `Dns.Dns` → `import { lookup, resolve, reverse } from 'node:dns/promises'`; in an op's spec only where tests substitute it: `deps: { lookup: typeof lookup }`
- `Dns.make` → `const dns = { lookup, resolve, reverse }`, or a `new Resolver()` instance, which has the same methods plus `setServers` and `cancel`
- `Dns.StaticZone` (interface) → `const zone: Record<string, string[]> = { 'db.internal': ['10.0.0.5'] }`
- `Dns.makeStatic` → `const lookupFake = async (host: string) => { const found = zone[host]; if (!found) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return found.map((address) => ({ address, family: isIP(address) })) }`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Dns.RecordFields` (type) → Nothing to write: records are plain objects without a brand to strip
- `Dns.isDnsRecord` → Nothing to check: the value came from `resolve*` and is typed
- `Dns.layerStatic` → `await run(op, { lookup: lookupFake })`

**Provided or proposed by better-effect, or still open** (1)

- `Dns.DnsError` → `class DnsError extends NamedError('DnsError')<{ kind: DnsErrorKind; code?: string; hostname: string; cause: unknown }> {}` with the curried classifier `toDnsError(hostname)(cause)` (`core`)

## Use these instead

`Dns.layerStatic`: a layer so tests can pretend to be a name server. An object with a `lookup` function was also willing to pretend.

- Nothing to install: `node:dns/promises` on Node, Bun and Deno; without a resolver: `await (await fetch('https://cloudflare-dns.com/dns-query?name=' + name + '&type=MX', { headers: { accept: 'application/dns-json' }, signal })).json()`
- [tangerine](https://www.npmjs.com/package/tangerine): DNS-over-HTTPS resolver with the `dns.promises.Resolver` interface, with caching and retries. Fits because: drop-in for the built-in resolver where there is no UDP (or no trust in the local resolver).
- [dns-packet](https://www.npmjs.com/package/dns-packet): encode and decode DNS wire-format packets. Fits because: for code that speaks DNS itself (mDNS, custom transports); plain objects and buffers.
- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): TTL-respecting cache in front of `dns.lookup`. Fits because: same signature as the built-in; plugs into agents and `net.connect`.

## Notes and gaps

- Cancellation: the `node:dns/promises` functions take no `AbortSignal`. Use a `Resolver` instance and call `resolver.cancel()` from the op's `signal` (`signal.addEventListener('abort', () => resolver.cancel(), { once: true })`), or bound the op with `timeout` from `@better-effect/core`. The DNS-over-HTTPS spelling takes `signal` directly (CC-05).
- Upstream guarantees a non-empty result array and reports an empty answer as a failure. Node rejects with `ENODATA` / `ENOTFOUND` in the same cases, so the arrays you receive are non-empty in practice; the type is still `string[]`.
- Node's records differ in field names from upstream's (`exchange`/`priority` match; SOA uses `nsname`/`hostmaster`/`minttl`; SRV uses `name`; CAA uses the tag as property name). The rows show Node's names because that is what code will see.
- Docs: section "DNS (upstream: net/Dns)" in the proposed page "Network addresses and DNS: use the runtime, bring a parser" (see `net/index`).

---
<!-- file: api/packages/effect/net/Host.md -->

# packages/effect/net/Host → better-effect

Upstream purpose: Unresolved hosts as values: a branded, normalized domain-name string (lowercase ASCII, IDNA-converted, length-checked), a host type that is an IP address, a zoned IPv6 literal or a domain name, a host-and-port pair with parsing and formatting (`host:port`, `[IPv6]:port`), fully-qualified-name helpers, and a parser for hosts files. Each parser exists in a result-returning and a throwing form, and in from-string and from-any-input forms.

Module disposition: platform → strings: `domainToASCII` from `node:url` (or `new URL('http://' + name).hostname`) to normalize, `isIP` from `node:net` to tell literals from names, `{ host, port }` objects as taken by `net.connect`

Package fate: see package summary (`net/index`)

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DomainName` | type | `platform` | `string`, normalized once: `domainToASCII(input)` from `node:url` (lowercases, applies IDNA, returns `''` when the name is invalid) | No brand. At boundaries an address is a `string`; parse once, where you need to compute |
| `DomainNameInput` | type | `platform` | `string` | The same type before normalizing |
| `Host` | type | `platform` | `string`; `isIP(host)` (returns `0`, `4` or `6`) tells an address literal from a name | What `net.connect({ host })`, `fetch` and every driver take. `node:net` is available on Node, Bun and Deno; in browsers and bare edge runtimes use the `ipaddr.js` spelling |
| `HostInput` | type | `platform` | `string` | Bytes or tuples are converted where they arise: `octets.join('.')` |
| `HostPort` | interface | `platform` | `type HostPort = { host: string; port: number }` | Structurally what `net.connect`, `tls.connect` and `server.listen` accept |
| `HostPortParts` | interface | `platform` | `{ host: string; port: number }` | The same object; there is no separate unparsed form |
| `HostPortInput` | type | `platform` | `string \| { host: string; port: number }` | Normalize at the boundary: `typeof x === 'string' ? parseHostPort(x) : x` |
| `isDomainName` | const | `platform` | `const isDomainName = (s: string) => s.length <= 253 && /^(?!-)[a-z0-9_-]{1,63}(?<!-)(\.(?!-)[a-z0-9_-]{1,63}(?<!-))*\.?$/.test(s)` | A syntax check on the already-lowercased ASCII form. `domainToASCII` alone does not check label lengths or empty labels |
| `isHost` | const | `platform` | `isIP(s) !== 0 \|\| isDomainName(s)` | `isIP` accepts zoned literals such as `fe80::1%eth0` |
| `isHostPort` | const | `platform` | `typeof x === 'object' && x !== null && typeof x.host === 'string' && Number.isInteger(x.port)` | Only for `unknown`; a typed value needs no guard |
| `domainNameFromString` | const | `platform` | `const name = domainToASCII(input); if (!name \|\| !isDomainName(name)) return fail(new BadAddress({ input }))` | `BadAddress` is the app-defined `NamedError` failure from `net/NetAddress#NetAddressError` |
| `domainNameFromStringUnsafe` | const | `platform` | `const name = domainToASCII('db.internal')` | For literals in source there is nothing to check |
| `domainNameFromInput` | const | `platform` | `const name = domainToASCII(input); if (!name \|\| !isDomainName(name)) return fail(new BadAddress({ input }))` | Same line; inputs are strings |
| `domainNameFromInputUnsafe` | const | `platform` | `const name = domainToASCII(input)` | Same |
| `hostFromString` | const | `platform` | `const host = isIP(input) ? input : domainToASCII(input); if (!host) return fail(new BadAddress({ input }))` | Add `isDomainName(host)` for the strict name check. To canonicalize an IPv6 literal: `ipaddr.parse(input).toString()` |
| `hostFromStringUnsafe` | const | `platform` | `const host = new URL('http://' + input).hostname` | The `URL` constructor throws on an invalid host and normalizes names and IPv4 literals; wrap IPv6 literals in brackets first |
| `hostFromInput` | const | `platform` | `const host = isIP(input) ? input : domainToASCII(input); if (!host) return fail(new BadAddress({ input }))` | Same line |
| `hostFromInputUnsafe` | const | `platform` | `const host = isIP(input) ? input : domainToASCII(input)` | Same |
| `formatHost` | const | `platform` | `host` | It already is the text |
| `isFullyQualified` | const | `platform` | `name.endsWith('.')` | A trailing dot stops search-domain expansion |
| `toFullyQualified` | const | `platform` | `name.endsWith('.') ? name : name + '.'` | One expression |
| `toRelative` | const | `platform` | `name.length > 1 && name.endsWith('.') ? name.slice(0, -1) : name` | The root name `.` stays as it is |
| `hostPort` | const | `platform` | `if (!Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: String(port) })); const endpoint = { host, port }` | An object literal after one range check |
| `hostPortUnsafe` | const | `platform` | `const endpoint = { host: 'db.internal', port: 5432 }` | Literal |
| `hostPortFromString` | const | `platform` | `const parseHostPort = (s: string) => { const i = s.lastIndexOf(':'); const host = s.slice(0, i).replace(/^\[\|\]$/g, ''); const p = s.slice(i + 1); return i > 0 && host !== '' && /^\d+$/.test(p) && Number(p) <= 65535 ? { host, port: Number(p) } : undefined }` | Handles `host:port`, `[IPv6]:port` and `[IPv6%zone]:port`. Returns `undefined` on bad input; in an op: `const ep = parseHostPort(s); if (!ep) return fail(new BadAddress({ input: s }))`. Do not use `net.SocketAddress.parse` for this: it goes through URL parsing and loses port 80 |
| `hostPortFromStringUnsafe` | const | `platform` | `const ep = parseHostPort('db.internal:5432')!` | `parseHostPort` is the four-line helper in `net/Host#hostPortFromString` |
| `hostPortFromInput` | const | `platform` | `const ep = typeof x === 'string' ? parseHostPort(x) : x; if (!ep) return fail(new BadAddress({ input: String(x) }))` | `parseHostPort` is the four-line helper in `net/Host#hostPortFromString` |
| `hostPortFromInputUnsafe` | const | `platform` | `const ep = typeof x === 'string' ? parseHostPort(x)! : x` | `parseHostPort` is the four-line helper in `net/Host#hostPortFromString` |
| `formatHostPort` | const | `platform` | `host.includes(':') ? '[' + host + ']:' + port : host + ':' + port` | IPv6 literals get brackets |
| `HostsTable` | type | `platform` | `Map<string, string[]>` | Name → addresses |
| `parseHostsFile` | const | `platform` | `const hosts = new Map<string, string[]>(); for (const line of text.split(/\r?\n/)) { const [ip, ...names] = line.split('#')[0]!.trim().split(/\s+/); if (ip && isIP(ip)) for (const n of names) hosts.set(n.toLowerCase(), [...(hosts.get(n.toLowerCase()) ?? []), ip]) }` | Rarely needed: `lookup` from `node:dns/promises` already consults the system hosts file |

## You already have this

A host is a string and a port is a number. Thirty-one exports later, a host is a branded string and a port is still a number.

**Already in the language or runtime** (`platform`, 31)

- `Host.DomainName` (type) → `string`, normalized once: `domainToASCII(input)` from `node:url` (lowercases, applies IDNA, returns `''` when the name is invalid)
- `Host.DomainNameInput` (type) → `string`
- `Host.Host` (type) → `string`; `isIP(host)` (returns `0`, `4` or `6`) tells an address literal from a name
- `Host.HostInput` (type) → `string`
- `Host.HostPort` (interface) → `type HostPort = { host: string; port: number }`
- `Host.HostPortParts` (interface) → `{ host: string; port: number }`
- `Host.HostPortInput` (type) → `string | { host: string; port: number }`
- `Host.isDomainName` → `const isDomainName = (s: string) => s.length <= 253 && /^(?!-)[a-z0-9_-]{1,63}(?<!-)(\.(?!-)[a-z0-9_-]{1,63}(?<!-))*\.?$/.test(s)`
- `Host.isHost` → `isIP(s) !== 0 || isDomainName(s)`
- `Host.isHostPort` → `typeof x === 'object' && x !== null && typeof x.host === 'string' && Number.isInteger(x.port)`
- `Host.domainNameFromString` → `const name = domainToASCII(input); if (!name || !isDomainName(name)) return fail(new BadAddress({ input }))`
- `Host.domainNameFromStringUnsafe` → `const name = domainToASCII('db.internal')`
- `Host.domainNameFromInput` → `const name = domainToASCII(input); if (!name || !isDomainName(name)) return fail(new BadAddress({ input }))`
- `Host.domainNameFromInputUnsafe` → `const name = domainToASCII(input)`
- `Host.hostFromString` → `const host = isIP(input) ? input : domainToASCII(input); if (!host) return fail(new BadAddress({ input }))`
- `Host.hostFromStringUnsafe` → `const host = new URL('http://' + input).hostname`
- `Host.hostFromInput` → `const host = isIP(input) ? input : domainToASCII(input); if (!host) return fail(new BadAddress({ input }))`
- `Host.hostFromInputUnsafe` → `const host = isIP(input) ? input : domainToASCII(input)`
- `Host.formatHost` → `host`
- `Host.isFullyQualified` → `name.endsWith('.')`
- `Host.toFullyQualified` → `name.endsWith('.') ? name : name + '.'`
- `Host.toRelative` → `name.length > 1 && name.endsWith('.') ? name.slice(0, -1) : name`
- `Host.hostPort` → `if (!Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: String(port) })); const endpoint = { host, port }`
- `Host.hostPortUnsafe` → `const endpoint = { host: 'db.internal', port: 5432 }`
- `Host.hostPortFromString` → `const parseHostPort = (s: string) => { const i = s.lastIndexOf(':'); const host = s.slice(0, i).replace(/^\[|\]$/g, ''); const p = s.slice(i + 1); return i > 0 && host !== '' && /^\d+$/.test(p) && Number(p) <= 65535 ? { host, port: Number(p) } : undefined }`
- `Host.hostPortFromStringUnsafe` → `const ep = parseHostPort('db.internal:5432')!`
- `Host.hostPortFromInput` → `const ep = typeof x === 'string' ? parseHostPort(x) : x; if (!ep) return fail(new BadAddress({ input: String(x) }))`
- `Host.hostPortFromInputUnsafe` → `const ep = typeof x === 'string' ? parseHostPort(x)! : x`
- `Host.formatHostPort` → `host.includes(':') ? '[' + host + ']:' + port : host + ':' + port`
- `Host.HostsTable` (type) → `Map<string, string[]>`
- `Host.parseHostsFile` → `const hosts = new Map<string, string[]>(); for (const line of text.split(/\r?\n/)) { const [ip, ...names] = line.split('#')[0]!.trim().split(/\s+/); if (ip && isIP(ip)) for (const n of names) hosts.set(n.toLowerCase(), [...(hosts.get(n.toLowerCase()) ?? []), ip]) }`

## Use these instead

`Host.formatHost`: returns the host. It was already the host.

- Nothing to install: `domainToASCII` (`node:url`), `isIP` (`node:net`), `URL`, string methods
- [tldts](https://www.npmjs.com/package/tldts): public-suffix-aware host parsing: registrable domain, subdomain, `isIp`. Fits because: answers the question a domain-name brand cannot (is this `example.co.uk` or a subdomain of it), from a string in, plain object out.
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): canonical text for IP literals inside hosts. Fits because: small, no dependencies, works in browsers and on edge runtimes.

## Notes and gaps

- The validating regular expression accepts underscores (service labels such as `_dmarc`) like upstream does. Tighten it if you only accept host names in the strict sense.
- Failure typing follows C17: input from configuration or users fails with the typed `BadAddress`; a literal in source is trusted. Upstream's eight `…Unsafe` twins therefore need no counterpart.
- `domainToASCII` is a Node API (also in Bun and Deno). In browsers, `new URL('http://' + name).hostname` performs the same normalization.

---
<!-- file: api/packages/effect/net/IpInterface.md -->

# packages/effect/net/IpInterface → better-effect

Upstream purpose: An interface address: an IP address together with a prefix length, keeping the host bits (for example `192.168.1.10/24`). Types per family, input types, guards, a checked constructor, parsers for strings with a required or optional prefix, from-any-input converters, throwing twins and a formatter.

Module disposition: out-of-scope → `ipaddr.parseCIDR('192.168.1.10/24')` from `ipaddr.js`, which returns the `[address, prefixLength]` tuple; on Node the string itself is what `os.networkInterfaces()` reports as `cidr`

Package fate: see package summary (`net/index`)

## Exports (22)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IpInterface` | interface | `out-of-scope` | `type IpInterface = [ipaddr.IPv4 \| ipaddr.IPv6, number]` | The tuple type `parseCIDR` returns |
| `Ipv4Interface` | type | `out-of-scope` | `[ipaddr.IPv4, number]` | Returned by `ipaddr.IPv4.parseCIDR` |
| `Ipv6Interface` | type | `out-of-scope` | `[ipaddr.IPv6, number]` | Returned by `ipaddr.IPv6.parseCIDR` |
| `IpInterfaceParts` | interface | `platform` | `{ address: string; prefixLength: number }` | A plain object when you carry the two apart; `address + '/' + prefixLength` joins them |
| `IpInterfaceInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `Ipv4InterfaceInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `Ipv6InterfaceInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `IpInterface` | namespace | `not-needed` | Optional prefix: `s.includes('/') ? ipaddr.parseCIDR(s) : [ipaddr.parse(s), ipaddr.parse(s).kind() === 'ipv4' ? 32 : 128]` | The namespace holds one options type (prefix required or optional). Namespaces are not erasable syntax (C-09); the choice is a conditional at the call |
| `isIpv4Interface` | const | `out-of-scope` | `iface[0].kind() === 'ipv4'`; on a string `ipaddr.IPv4.isValidCIDR(s)` | `kind()` narrows nothing by itself; use `instanceof ipaddr.IPv4` when the compiler should know |
| `isIpv6Interface` | const | `out-of-scope` | `iface[0].kind() === 'ipv6'`; on a string `ipaddr.IPv6.isValidCIDR(s)` | Same |
| `isIpInterface` | const | `out-of-scope` | `ipaddr.isValidCIDR(s)` | On a string; a typed tuple needs no guard |
| `make` | const | `out-of-scope` | `const max = addr.kind() === 'ipv4' ? 32 : 128; if (!Number.isInteger(prefix) \|\| prefix < 0 \|\| prefix > max) return fail(new BadAddress({ input: String(prefix) })); const iface = [addr, prefix] as const` | `BadAddress` is the app-defined `NamedError` failure from `net/NetAddress#NetAddressError` |
| `ipv4FromString` | const | `out-of-scope` | `if (!ipaddr.IPv4.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv4.parseCIDR(s)` | `ipaddr.parseCIDR` returns the tuple `[address, prefixLength]` and throws on bad input |
| `ipv6FromString` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv6.parseCIDR(s)` | `ipaddr.parseCIDR` returns the tuple `[address, prefixLength]` and throws on bad input |
| `fromString` | const | `out-of-scope` | `if (!ipaddr.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const [addr, prefix] = ipaddr.parseCIDR(s)` | `ipaddr.parseCIDR` returns the tuple `[address, prefixLength]` and throws on bad input. Host bits are kept |
| `ipv4FromInput` | const | `out-of-scope` | `if (!ipaddr.IPv4.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv4.parseCIDR(s)` | Inputs are strings |
| `ipv6FromInput` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv6.parseCIDR(s)` | Inputs are strings |
| `fromInput` | const | `out-of-scope` | `if (!ipaddr.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.parseCIDR(s)` | Inputs are strings |
| `fromInputUnsafe` | const | `out-of-scope` | `const iface = ipaddr.parseCIDR(s)` | The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `makeUnsafe` | const | `out-of-scope` | `const iface = [ipaddr.parse('192.168.1.10'), 24] as const` | The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `fromStringUnsafe` | const | `out-of-scope` | `const iface = ipaddr.parseCIDR('192.168.1.10/24')` | The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `format` | const | `out-of-scope` | `addr.toString() + '/' + prefix` (the tuple from `parseCIDR` also has a `toString()` that prints exactly this) | IPv6 text comes out compressed and lowercase |

## You already have this

An address and a number between 0 and 128, with twenty-two exports to keep them together. A two-element tuple manages.

**Already in the language or runtime** (`platform`, 4)

- `IpInterface.IpInterfaceParts` (interface) → `{ address: string; prefixLength: number }`
- `IpInterface.IpInterfaceInput` (type) → `string`
- `IpInterface.Ipv4InterfaceInput` (type) → `string`
- `IpInterface.Ipv6InterfaceInput` (type) → `string`

**The concept is gone; write this instead** (`not-needed`, 1)

- `IpInterface.IpInterface` (namespace) → Optional prefix: `s.includes('/') ? ipaddr.parseCIDR(s) : [ipaddr.parse(s), ipaddr.parse(s).kind() === 'ipv4' ? 32 : 128]`

**Not ours to ship; write or use this instead** (`out-of-scope`, 17)

- `IpInterface.IpInterface` (interface) → `type IpInterface = [ipaddr.IPv4 | ipaddr.IPv6, number]`
- `IpInterface.Ipv4Interface` (type) → `[ipaddr.IPv4, number]`
- `IpInterface.Ipv6Interface` (type) → `[ipaddr.IPv6, number]`
- `IpInterface.isIpv4Interface` → `iface[0].kind() === 'ipv4'`; on a string `ipaddr.IPv4.isValidCIDR(s)`
- `IpInterface.isIpv6Interface` → `iface[0].kind() === 'ipv6'`; on a string `ipaddr.IPv6.isValidCIDR(s)`
- `IpInterface.isIpInterface` → `ipaddr.isValidCIDR(s)`
- `IpInterface.make` → `const max = addr.kind() === 'ipv4' ? 32 : 128; if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) return fail(new BadAddress({ input: String(prefix) })); const iface = [addr, prefix] as const`
- `IpInterface.ipv4FromString` → `if (!ipaddr.IPv4.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv4.parseCIDR(s)`
- `IpInterface.ipv6FromString` → `if (!ipaddr.IPv6.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv6.parseCIDR(s)`
- `IpInterface.fromString` → `if (!ipaddr.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const [addr, prefix] = ipaddr.parseCIDR(s)`
- `IpInterface.ipv4FromInput` → `if (!ipaddr.IPv4.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv4.parseCIDR(s)`
- `IpInterface.ipv6FromInput` → `if (!ipaddr.IPv6.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.IPv6.parseCIDR(s)`
- `IpInterface.fromInput` → `if (!ipaddr.isValidCIDR(s)) return fail(new BadAddress({ input: s })); const iface = ipaddr.parseCIDR(s)`
- `IpInterface.fromInputUnsafe` → `const iface = ipaddr.parseCIDR(s)`
- `IpInterface.makeUnsafe` → `const iface = [ipaddr.parse('192.168.1.10'), 24] as const`
- `IpInterface.fromStringUnsafe` → `const iface = ipaddr.parseCIDR('192.168.1.10/24')`
- `IpInterface.format` → `addr.toString() + '/' + prefix` (the tuple from `parseCIDR` also has a `toString()` that prints exactly this)

## Use these instead

`IpInterface.format`: joins an address and a number with a slash.

- Nothing to install: on Node: `os.networkInterfaces().eth0?.map((a) => a.cidr)` already gives interface addresses in this notation
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): parse and validate addresses and CIDR notation, IPv4 and IPv6. Fits because: tiny, dependency-free, runs on every target runtime; `isValidCIDR` gives the non-throwing check that the typed-failure pattern needs.
- [cidr-tools](https://www.npmjs.com/package/cidr-tools): normalize, merge, exclude and compare CIDR ranges given as strings. Fits because: string in, string or boolean out; pairs well when you only compare networks.

## Notes and gaps

- `ipaddr` is the default export of `ipaddr.js`: `import ipaddr from 'ipaddr.js'`.
- The interface/network distinction (host bits kept or cleared) is real and worth one sentence in the docs: `parseCIDR` keeps them; `net/IpNetwork` shows how to clear them.

---
<!-- file: api/packages/effect/net/IpNetwork.md -->

# packages/effect/net/IpNetwork → better-effect

Upstream purpose: A canonical IP network prefix (address with no host bits set, plus prefix length): types per family, guards, a strict constructor that rejects host bits, constructors that clear them from an address or an interface, strict CIDR parsers, from-any-input converters, throwing twins, a formatter, first and last address, address count, and containment and overlap tests.

Module disposition: out-of-scope → CIDR strings handled by `cidr-tools` (`normalizeCidr`, `containsCidr`, `overlapCidr`, `parseCidr`) and `ipaddr.js` (`networkAddressFromCIDR`, `match`); on Node `net.BlockList` for membership tests

Package fate: see package summary (`net/index`)

## Exports (30)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IpNetwork` | interface | `platform` | `string` in canonical CIDR form, e.g. `'10.0.0.0/8'` (produced by `normalizeCidr`) | Canonical text compares with `===` and works as a `Map` key |
| `Ipv4Network` | type | `platform` | `string`; `parseCidr(net).version === 4` | `parseCidr` from `cidr-tools` returns `{ version, prefix, start, end }` with bigint bounds |
| `Ipv6Network` | type | `platform` | `string`; `parseCidr(net).version === 6` | Same |
| `IpNetworkParts` | type | `platform` | `{ address: string; prefixLength: number }` | Joined with `address + '/' + prefixLength` |
| `IpNetworkInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `Ipv4NetworkInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `Ipv6NetworkInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `isIpv4Network` | const | `out-of-scope` | `ipaddr.IPv4.isValidCIDR(s) && normalizeCidr(s) === s` | Valid and canonical |
| `isIpv6Network` | const | `out-of-scope` | `ipaddr.IPv6.isValidCIDR(s) && normalizeCidr(s) === s` | Valid and canonical (compressed lowercase text) |
| `isIpNetwork` | const | `out-of-scope` | `ipaddr.isValidCIDR(s) && normalizeCidr(s) === s` | Valid and canonical |
| `make` | const | `out-of-scope` | `const [addr] = ipaddr.parseCIDR(s); if (networkOf(s).toString() !== addr.toString()) return fail(new BadAddress({ input: s }))` | Rejects host bits, as upstream does. `networkOf` is the helper from `net/IpNetwork#fromAddress` |
| `fromAddress` | const | `out-of-scope` | `const net = normalizeCidr('10.1.2.3/8')` → `'10.0.0.0/8'`; as an address object: `const networkOf = (s: string) => (ipaddr.parseCIDR(s)[0].kind() === 'ipv4' ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(s)` | Clears the host bits |
| `fromInterface` | const | `out-of-scope` | `const net = normalizeCidr(ifaceCidr)` | An interface address in CIDR text becomes its network |
| `ipv4FromString` | const | `out-of-scope` | `if (!ipaddr.IPv4.isValidCIDR(s) \|\| networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s }))` | Strict: valid IPv4 CIDR without host bits |
| `ipv6FromString` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValidCIDR(s) \|\| networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s }))` | Strict: valid IPv6 CIDR without host bits |
| `fromString` | const | `out-of-scope` | `if (!ipaddr.isValidCIDR(s) \|\| networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s })); const net = normalizeCidr(s)` | Strict parse, canonical result. Lenient (accept host bits and clear them): only the `isValidCIDR` check, then `normalizeCidr` |
| `ipv4FromInput` | const | `out-of-scope` | The `ipv4FromString` line; inputs are strings | At boundaries an address is a `string`; parse once, where you need to compute |
| `ipv6FromInput` | const | `out-of-scope` | The `ipv6FromString` line; inputs are strings | At boundaries an address is a `string`; parse once, where you need to compute |
| `fromInput` | const | `out-of-scope` | The `fromString` line; inputs are strings | At boundaries an address is a `string`; parse once, where you need to compute |
| `fromInputUnsafe` | const | `out-of-scope` | `const net = normalizeCidr(s)` | `normalizeCidr` throws on invalid text. The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `makeUnsafe` | const | `out-of-scope` | `const net = '10.0.0.0/8'` | A literal you wrote is canonical because you wrote it so |
| `fromAddressUnsafe` | const | `out-of-scope` | `const net = normalizeCidr(address + '/' + prefix)` | The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `fromStringUnsafe` | const | `out-of-scope` | `const net = normalizeCidr('10.0.0.0/8')` | The throwing variant is the library's default; a bad literal in source is a defect (DL-27) |
| `format` | const | `out-of-scope` | `normalizeCidr(s)` | Canonical address text plus decimal prefix |
| `firstAddress` | const | `out-of-scope` | `ipaddr.IPv4.networkAddressFromCIDR(s).toString()` (`ipaddr.IPv6.…` for IPv6) | Or as a bigint: `parseCidr(s).start` |
| `lastAddress` | const | `out-of-scope` | `ipaddr.IPv4.broadcastAddressFromCIDR(s).toString()` (`ipaddr.IPv6.…` for IPv6) | Or as a bigint: `parseCidr(s).end` |
| `addressCount` | const | `out-of-scope` | `const { start, end } = parseCidr(s); const count = end - start + 1n` | A bigint, as upstream |
| `contains` | const | `out-of-scope` | `containsCidr('10.0.0.0/8', '10.1.2.3')`; with objects `addr.kind() === range[0].kind() && addr.match(range)`; on Node `const list = new BlockList(); list.addSubnet('10.0.0.0', 8); list.check(ip)` | `addr.match` throws when the families differ, hence the `kind()` check; `containsCidr` returns `false`. `BlockList` is from `node:net` |
| `containsNetwork` | const | `out-of-scope` | `containsCidr(outer, inner)` | True when every address of `inner` is in `outer` |
| `overlaps` | const | `out-of-scope` | `overlapCidr(a, b)` | True when the two ranges share an address |

## You already have this

CIDR arithmetic: famously easy to get wrong, which is the best argument for using the library everyone else already debugged.

**Already in the language or runtime** (`platform`, 7)

- `IpNetwork.IpNetwork` (interface) → `string` in canonical CIDR form, e.g. `'10.0.0.0/8'` (produced by `normalizeCidr`)
- `IpNetwork.Ipv4Network` (type) → `string`; `parseCidr(net).version === 4`
- `IpNetwork.Ipv6Network` (type) → `string`; `parseCidr(net).version === 6`
- `IpNetwork.IpNetworkParts` (type) → `{ address: string; prefixLength: number }`
- `IpNetwork.IpNetworkInput` (type) → `string`
- `IpNetwork.Ipv4NetworkInput` (type) → `string`
- `IpNetwork.Ipv6NetworkInput` (type) → `string`

**Not ours to ship; write or use this instead** (`out-of-scope`, 23)

- `IpNetwork.isIpv4Network` → `ipaddr.IPv4.isValidCIDR(s) && normalizeCidr(s) === s`
- `IpNetwork.isIpv6Network` → `ipaddr.IPv6.isValidCIDR(s) && normalizeCidr(s) === s`
- `IpNetwork.isIpNetwork` → `ipaddr.isValidCIDR(s) && normalizeCidr(s) === s`
- `IpNetwork.make` → `const [addr] = ipaddr.parseCIDR(s); if (networkOf(s).toString() !== addr.toString()) return fail(new BadAddress({ input: s }))`
- `IpNetwork.fromAddress` → `const net = normalizeCidr('10.1.2.3/8')` → `'10.0.0.0/8'`; as an address object: `const networkOf = (s: string) => (ipaddr.parseCIDR(s)[0].kind() === 'ipv4' ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(s)`
- `IpNetwork.fromInterface` → `const net = normalizeCidr(ifaceCidr)`
- `IpNetwork.ipv4FromString` → `if (!ipaddr.IPv4.isValidCIDR(s) || networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s }))`
- `IpNetwork.ipv6FromString` → `if (!ipaddr.IPv6.isValidCIDR(s) || networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s }))`
- `IpNetwork.fromString` → `if (!ipaddr.isValidCIDR(s) || networkOf(s).toString() !== ipaddr.parseCIDR(s)[0].toString()) return fail(new BadAddress({ input: s })); const net = normalizeCidr(s)`
- `IpNetwork.ipv4FromInput` → The `ipv4FromString` line; inputs are strings
- `IpNetwork.ipv6FromInput` → The `ipv6FromString` line; inputs are strings
- `IpNetwork.fromInput` → The `fromString` line; inputs are strings
- `IpNetwork.fromInputUnsafe` → `const net = normalizeCidr(s)`
- `IpNetwork.makeUnsafe` → `const net = '10.0.0.0/8'`
- `IpNetwork.fromAddressUnsafe` → `const net = normalizeCidr(address + '/' + prefix)`
- `IpNetwork.fromStringUnsafe` → `const net = normalizeCidr('10.0.0.0/8')`
- `IpNetwork.format` → `normalizeCidr(s)`
- `IpNetwork.firstAddress` → `ipaddr.IPv4.networkAddressFromCIDR(s).toString()` (`ipaddr.IPv6.…` for IPv6)
- `IpNetwork.lastAddress` → `ipaddr.IPv4.broadcastAddressFromCIDR(s).toString()` (`ipaddr.IPv6.…` for IPv6)
- `IpNetwork.addressCount` → `const { start, end } = parseCidr(s); const count = end - start + 1n`
- `IpNetwork.contains` → `containsCidr('10.0.0.0/8', '10.1.2.3')`; with objects `addr.kind() === range[0].kind() && addr.match(range)`; on Node `const list = new BlockList(); list.addSubnet('10.0.0.0', 8); list.check(ip)`
- `IpNetwork.containsNetwork` → `containsCidr(outer, inner)`
- `IpNetwork.overlaps` → `overlapCidr(a, b)`

## Use these instead

`IpNetwork.overlaps`: two ranges overlap when neither ends before the other starts. Now also available with dual signatures.

- Nothing to install: on Node, Bun and Deno: `net.BlockList` (`addSubnet`, `addRange`, `addAddress`, `check`) answers "is this address in any of these networks" without a dependency
- [cidr-tools](https://www.npmjs.com/package/cidr-tools): normalize, contain, overlap, merge, exclude and expand CIDR ranges. Fits because: strings and bigints, ESM, no classes to learn.
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): network and broadcast address, `match` against a range, named special ranges. Fits because: dependency-free and portable; `subnetMatch` classifies an address against a table of ranges.
- [ip-address](https://www.npmjs.com/package/ip-address): `Address4` / `Address6` classes with subnet arithmetic and bigint conversion. Fits because: an alternative when you want objects with methods (`isInSubnet`, `startAddress`, `endAddress`).

## Notes and gaps

- Carrying networks as canonical strings (and parsing at the point of computation) keeps them serializable, comparable and usable as config values validated by a Standard Schema validator: `z.string().check(z.refine((s) => ipaddr.isValidCIDR(s)))` (valibot spelling).
- Allow-lists and deny-lists are the usual reason for this module. On Node the built-in `BlockList` is the shortest correct answer.
- `ipaddr` is the default export of `ipaddr.js`; `normalizeCidr`, `containsCidr`, `overlapCidr`, `parseCidr` are named exports of `cidr-tools`.

---
<!-- file: api/packages/effect/net/NetAddress.md -->

# packages/effect/net/NetAddress → better-effect

Upstream purpose: Network addresses as immutable values: IPv4 and IPv6 addresses, MAC addresses, zoned IPv6 literals, resolved internet socket addresses (address, port, IPv6 scope id) and Unix-domain socket paths. For each there are input types, guards, constants, checked and throwing constructors from strings, octets, bytes or any input, conversions back to octets and text, classification predicates that also refine the type (loopback, private, link-local, multicast, broadcast, unicast, unique-local, unspecified, MAC administration bits), IPv4-mapped IPv6 conversion, scope-id helpers over network-interface data, and formatters for hosts, sockets and URLs.

Module disposition: out-of-scope → strings at the boundaries; `isIP` / `isIPv4` / `isIPv6` and `SocketAddress` from `node:net` for validation; the `ipaddr.js` package for parsing, classification (`range()`), byte access and IPv4-mapped conversion; `{ host, port }` and `{ path }` objects as socket addresses

Package fate: see package summary (`net/index`)

## Exports (129)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Ipv4Address` | interface | `out-of-scope` | `ipaddr.IPv4` (from `ipaddr.parse('192.168.1.10')`); carried as the string `'192.168.1.10'` | At boundaries an address is a `string`; parse once, where you need to compute |
| `Ipv6Address` | interface | `out-of-scope` | `ipaddr.IPv6` (from `ipaddr.parse('2001:db8::1')`); carried as its canonical string | A zone, when present, is in `addr.zoneId` |
| `IpAddress` | type | `out-of-scope` | `ipaddr.IPv4 \| ipaddr.IPv6` | What `ipaddr.parse` returns; `addr.kind()` is `'ipv4'` or `'ipv6'` |
| `Ipv4Octets` | type | `platform` | `readonly [number, number, number, number]` (`addr.octets` on an `ipaddr.IPv4`) | A tuple type |
| `Ipv6Segments` | type | `platform` | `readonly number[]` of length 8 (`addr.parts` on an `ipaddr.IPv6`) | Eight 16-bit numbers |
| `MacAddressOctets` | type | `platform` | `readonly [number, number, number, number, number, number]` | A tuple type |
| `Ipv4AddressInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute. Bytes become text with `bytes.join('.')` |
| `Ipv6AddressInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute. Bytes: `ipaddr.fromByteArray([...bytes]).toString()` |
| `IpAddressInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `ScopedIpv6Literal` | type | `platform` | `string` such as `'fe80::1%eth0'`; parsed: `ipaddr.parse(s).zoneId === 'eth0'` | Node socket APIs take the zoned text directly as `host` |
| `ScopedIpv6LiteralInput` | type | `platform` | `string` | At boundaries an address is a `string`; parse once, where you need to compute |
| `MacAddress` | interface | `platform` | `string` such as `'aa:bb:cc:dd:ee:ff'` | A MAC address is carried as the lowercase colon-separated string that `os.networkInterfaces()` reports |
| `MacAddressInput` | type | `platform` | `string` | Octets become text with `octets.map((o) => o.toString(16).padStart(2, '0')).join(':')` |
| `MulticastAddress` | type | `not-needed` | `ipaddr.parse(s).range() === 'multicast'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `UnicastAddress` | type | `not-needed` | `!['multicast', 'unspecified', 'broadcast'].includes(ipaddr.parse(s).range())` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `BroadcastAddress` | type | `not-needed` | `s === '255.255.255.255'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `LoopbackAddress` | type | `not-needed` | `ipaddr.parse(s).range() === 'loopback'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `LinkLocalAddress` | type | `not-needed` | `ipaddr.parse(s).range() === 'linkLocal'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `UnspecifiedAddress` | type | `not-needed` | `s === '0.0.0.0' \|\| ipaddr.parse(s).range() === 'unspecified'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `PrivateAddress` | type | `not-needed` | `ipaddr.parse(s).range() === 'private'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `UniqueLocalAddress` | type | `not-needed` | `ipaddr.parse(s).range() === 'uniqueLocal'` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `LocallyAdministeredAddress` | type | `not-needed` | `(parseInt(mac.slice(0, 2), 16) & 2) !== 0` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `UniversallyAdministeredAddress` | type | `not-needed` | `(parseInt(mac.slice(0, 2), 16) & 2) === 0` | No proof-carrying brand: the check is an expression at the place where the decision is made |
| `InetAddressV4` | interface | `platform` | `{ host: '10.0.0.5', port: 5432 }`; as a validated object `new SocketAddress({ address: '10.0.0.5', port: 5432, family: 'ipv4' })` | `{ host, port }` is the shape `net.connect`, `tls.connect` and `server.listen` accept. `SocketAddress` is from `node:net` (Node, Bun, Deno); elsewhere use the plain `{ host, port }` object |
| `InetAddressV6` | interface | `platform` | `{ host: 'fe80::1%eth0', port: 5432 }`; or `new SocketAddress({ address: '2001:db8::1', port: 5432, family: 'ipv6' })` | The scope travels as the zone suffix of the host text, not as a separate number |
| `InetAddress` | type | `platform` | `type Endpoint = { host: string; port: number }` | `{ host, port }` is the shape `net.connect`, `tls.connect` and `server.listen` accept |
| `InetAddressParts` | interface | `platform` | `{ address: string; port: number; family: 'ipv4' \| 'ipv6' }` (`SocketAddressInitOptions` in `node:net`) | The constructor argument of `SocketAddress` |
| `InetAddressInput` | type | `platform` | `string \| { host: string; port: number }` | Normalize at the boundary with `parseHostPort`. `parseHostPort` is the helper in `net/Host#hostPortFromString` |
| `UnixPathAddress` | interface | `platform` | `{ path: string }` | The shape `net.connect({ path })` and `server.listen({ path })` accept |
| `SocketAddress` | type | `platform` | `type Target = { host: string; port: number } \| { path: string }` | Structurally `net.NetConnectOpts`; discriminate with `'path' in target` |
| `UnixPathAddressParts` | interface | `platform` | `{ path: string }` | The same object |
| `SocketAddress` | namespace | `not-needed` | Nothing to write: the input type is the union `string \| Target` | The namespace holds the input type of the socket-address converter. Namespaces are not erasable syntax (C-09) |
| `Family` | type | `not-needed` | Nothing to write: `addr instanceof ipaddr.IPv4` narrows | A type-level function from an address type to its family's base type; `instanceof` does the narrowing at run time and compile time |
| `IpFamily` | type | `platform` | `'IPv4' \| 'IPv6'` (as in `os.networkInterfaces()`); `isIP(s)` returns `4`, `6` or `0` | Node itself uses three spellings (`'IPv4'`, `'ipv4'`, `4`) depending on the API; use the one the API you call expects |
| `FamilyAddress` | type | `not-needed` | Nothing to write: `ipaddr.IPv4.parse` returns `ipaddr.IPv4`, `ipaddr.IPv6.parse` returns `ipaddr.IPv6` | A conditional type from family name to address type; the per-family parsers are already typed |
| `Inet` | type | `not-needed` | Nothing to write: `{ host: string; port: number }` covers both families | A conditional type from address type to socket-address type |
| `MulticastInterface` | type | `platform` | `string`: the interface's IPv4 address, or `'::%eth1'` for IPv6, as passed to `socket.setMulticastInterface(…)` and `socket.addMembership(group, iface)` of `node:dgram` | The native API takes text |
| `NetAddressError` | class | `core` | `class BadAddress extends NamedError('BadAddress')<{ input: string }> {}` | App-defined `NamedError` failure for addresses that come from configuration, users or the network. Literals in source need none (DL-27) |
| `isIpv4Address` | const | `platform` | `isIPv4(s)` from `node:net`; portable `ipaddr.IPv4.isValidFourPartDecimal(s)`; on a parsed value `addr.kind() === 'ipv4'` | `ipaddr.IPv4.isValid` alone also accepts legacy forms such as `0x7f.1`; the four-part check is the strict one |
| `isIpv6Address` | const | `platform` | `isIPv6(s)` from `node:net`; portable `ipaddr.IPv6.isValid(s)`; on a parsed value `addr.kind() === 'ipv6'` | Both accept a zone suffix |
| `isIpAddress` | const | `platform` | `isIP(s) !== 0` from `node:net`; portable `ipaddr.IPv4.isValidFourPartDecimal(s) \|\| ipaddr.IPv6.isValid(s)` | One call on Node |
| `width` | const | `platform` | `addr.kind() === 'ipv4' ? 32 : 128` | A conditional |
| `familyOf` | const | `platform` | `isIP(s)` (`4` or `6`); on a parsed value `addr.kind()` | The family is a property of the text |
| `isFamily` | const | `platform` | `isIP(s) === 6`; on a parsed value `addr instanceof ipaddr.IPv6` | `instanceof` narrows the union |
| `isMacAddress` | const | `platform` | `/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(s)` | Six colon-separated hex octets, the only form upstream accepts |
| `isInetAddressV4` | const | `platform` | `isIPv4(ep.host)`; with the class `SocketAddress.isSocketAddress(x) && x.family === 'ipv4'` | `SocketAddress` is from `node:net` (Node, Bun, Deno); elsewhere use the plain `{ host, port }` object |
| `isInetAddressV6` | const | `platform` | `isIPv6(ep.host)`; with the class `SocketAddress.isSocketAddress(x) && x.family === 'ipv6'` | `SocketAddress` is from `node:net` (Node, Bun, Deno); elsewhere use the plain `{ host, port }` object |
| `isInetAddress` | const | `platform` | `'host' in target && isIP(target.host) !== 0` | A resolved endpoint is one whose host is a literal |
| `isUnixPathAddress` | const | `platform` | `'path' in target` | Property check on the union |
| `isSocketAddress` | const | `platform` | `'path' in x \|\| ('host' in x && 'port' in x)` | Only for `unknown`; a typed value needs no guard |
| `ipv4FromBytesUnsafe` | const | `out-of-scope` | `ipaddr.fromByteArray([...bytes])` | Four bytes give an `ipaddr.IPv4`; it throws on any other length except 16 |
| `ipv6FromBytesUnsafe` | const | `out-of-scope` | `ipaddr.fromByteArray([...bytes])` | Sixteen bytes give an `ipaddr.IPv6` |
| `ipv4Loopback` | const | `platform` | `'127.0.0.1'` | A string literal |
| `ipv6Loopback` | const | `platform` | `'::1'` | A string literal |
| `loopbackAddresses` | const | `platform` | `['127.0.0.1', '::1']` | An array literal |
| `ipv4Unspecified` | const | `platform` | `'0.0.0.0'` | A string literal |
| `ipv6Unspecified` | const | `platform` | `'::'` | A string literal |
| `ipv4Broadcast` | const | `platform` | `'255.255.255.255'` | A string literal |
| `ipv4FromOctets` | const | `platform` | `if (octets.length !== 4 \|\| octets.some((o) => !Number.isInteger(o) \|\| o < 0 \|\| o > 255)) return fail(new BadAddress({ input: octets.join('.') })); const ip = octets.join('.')` | `new ipaddr.IPv4(octets)` does the same check and throws |
| `ipv6FromSegments` | const | `out-of-scope` | `const addr = new ipaddr.IPv6(parts)` | Throws unless there are eight 16-bit parts; `addr.toString()` gives canonical text |
| `macAddressFromOctets` | const | `platform` | `octets.map((o) => o.toString(16).padStart(2, '0')).join(':')` | After the same 0–255 check as for IPv4 octets when the numbers are untrusted |
| `macAddressFromString` | const | `platform` | `if (!/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(s)) return fail(new BadAddress({ input: s })); const mac = s.toLowerCase()` | `BadAddress` is the app-defined `NamedError` failure from the `NetAddressError` row |
| `macAddressFromStringUnsafe` | const | `platform` | `const mac = 'aa:bb:cc:dd:ee:ff'` | A literal |
| `macAddressFromInput` | const | `platform` | `const mac = typeof x === 'string' ? x.toLowerCase() : x.map((o) => o.toString(16).padStart(2, '0')).join(':')` after the check above | Two input shapes, one conditional |
| `macAddressFromInputUnsafe` | const | `platform` | `const mac = typeof x === 'string' ? x.toLowerCase() : x.map((o) => o.toString(16).padStart(2, '0')).join(':')` | Without the check |
| `ipv4FromString` | const | `out-of-scope` | `if (!ipaddr.IPv4.isValidFourPartDecimal(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv4.parse(s)` | Strict dotted decimal, no leading zeros. On Node the check can be `isIPv4(s)` |
| `ipv6FromString` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValid(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)` | Accepts `::` compression and a trailing embedded IPv4. On Node the check can be `isIPv6(s)` |
| `ipFromString` | const | `out-of-scope` | `if (isIP(s) === 0) return fail(new BadAddress({ input: s })); const addr = ipaddr.parse(s)` | `isIP` from `node:net` is the strict check; portable: `ipaddr.IPv4.isValidFourPartDecimal(s) \|\| ipaddr.IPv6.isValid(s)`. `BadAddress` is the app-defined `NamedError` failure from the `NetAddressError` row |
| `ipFromStringUnsafe` | const | `out-of-scope` | `const addr = ipaddr.parse('10.0.0.5')` | The throwing form is the library's default; a bad literal in source is a defect (DL-27) |
| `ipFromInput` | const | `out-of-scope` | `const addr = typeof x === 'string' ? ipaddr.parse(x) : ipaddr.fromByteArray([...x])` after `isIP(x) !== 0` for strings | Strings and byte arrays are the two inputs that occur in practice |
| `ipFromInputUnsafe` | const | `out-of-scope` | `const addr = typeof x === 'string' ? ipaddr.parse(x) : ipaddr.fromByteArray([...x])` | The throwing form is the library's default; a bad literal in source is a defect (DL-27) |
| `ipv4FromInput` | const | `out-of-scope` | `if (!ipaddr.IPv4.isValidFourPartDecimal(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv4.parse(s)` | Inputs are strings; bytes: `ipaddr.fromByteArray([...bytes])` |
| `ipv6FromInput` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValid(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)` | Inputs are strings; bytes: `ipaddr.fromByteArray([...bytes])` |
| `isScopedIpv6Literal` | const | `out-of-scope` | `ipaddr.IPv6.isValid(s) && ipaddr.IPv6.parse(s).zoneId !== undefined` | Without the library: `isIPv6(s) && s.includes('%')` |
| `scopedIpv6LiteralFromString` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValid(s) \|\| !s.includes('%')) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)` | `addr.zoneId` is the interface name or number; `addr.toString()` keeps it |
| `scopedIpv6LiteralFromInput` | const | `out-of-scope` | `if (!ipaddr.IPv6.isValid(s) \|\| !s.includes('%')) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)` | Inputs are strings |
| `ipv4ToOctets` | const | `platform` | `s.split('.').map(Number)`; on a parsed value `addr.octets` | On validated text |
| `ipv6ToSegments` | const | `out-of-scope` | `ipaddr.IPv6.parse(s).parts` | Eight numbers |
| `ipv6ToOctets` | const | `out-of-scope` | `ipaddr.IPv6.parse(s).toByteArray()` | Sixteen numbers; `Uint8Array.from(…)` for bytes |
| `macAddressToOctets` | const | `platform` | `mac.split(':').map((h) => parseInt(h, 16))` | On validated text |
| `formatMacAddress` | const | `platform` | `mac.toLowerCase()` | A MAC address is carried as the lowercase colon-separated string that `os.networkInterfaces()` reports |
| `isMacBroadcast` | const | `platform` | `mac.toLowerCase() === 'ff:ff:ff:ff:ff:ff'` | String comparison |
| `isMacMulticast` | const | `platform` | `(parseInt(mac.slice(0, 2), 16) & 1) === 1` | The group bit is the lowest bit of the first octet |
| `isMacUnicast` | const | `platform` | `(parseInt(mac.slice(0, 2), 16) & 1) === 0` | Group bit clear |
| `isMacLocallyAdministered` | const | `platform` | `(parseInt(mac.slice(0, 2), 16) & 2) !== 0` | The local bit is the second-lowest bit of the first octet |
| `isMacUniversallyAdministered` | const | `platform` | `(parseInt(mac.slice(0, 2), 16) & 2) === 0` | Local bit clear |
| `match` | const | `out-of-scope` | `addr instanceof ipaddr.IPv4 ? onV4(addr) : onV6(addr)` | A conditional expression; `instanceof` narrows both branches |
| `formatIp` | const | `out-of-scope` | `ipaddr.parse(s).toString()` | IPv6 comes out compressed and lowercase (RFC 5952). Without the library: `new URL('http://[' + s + ']').hostname.slice(1, -1)` canonicalizes IPv6 text |
| `isUnspecified` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'unspecified'` | `range()` names the special-purpose block the address falls in. For IPv4 this is the whole `0.0.0.0/8` block; for the single address compare with `'0.0.0.0'` |
| `isLoopback` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'loopback'` | `127.0.0.0/8` and `::1` |
| `isMulticast` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'multicast'`; MAC: `(parseInt(mac.slice(0, 2), 16) & 1) === 1` | `224.0.0.0/4` and `ff00::/8` |
| `isBroadcast` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'broadcast'`; MAC: `mac.toLowerCase() === 'ff:ff:ff:ff:ff:ff'` | Only `255.255.255.255` |
| `isUnicast` | const | `out-of-scope` | `!['multicast', 'unspecified', 'broadcast'].includes(ipaddr.parse(s).range())` | Upstream's definition: not multicast, not unspecified, not broadcast. Note `range() === 'unicast'` in `ipaddr.js` is narrower (it excludes private, loopback and the other special blocks) |
| `isLinkLocal` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'linkLocal'` | `169.254.0.0/16` and `fe80::/10` |
| `isPrivate` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'private'` | RFC 1918 ranges. For an outbound-request filter check the whole set (`private`, `loopback`, `linkLocal`, `uniqueLocal`, `carrierGradeNat`, `unspecified`, `reserved`) on the resolved address, or use `request-filtering-agent` |
| `isUniqueLocal` | const | `out-of-scope` | `ipaddr.parse(s).range() === 'uniqueLocal'` | `fc00::/7` |
| `isIpv4Mapped` | const | `out-of-scope` | `addr instanceof ipaddr.IPv6 && addr.isIPv4MappedAddress()` | `::ffff:0:0/96` |
| `toIpv4Mapped` | const | `out-of-scope` | `ipaddr.IPv4.parse(s).toIPv4MappedAddress()` | Returns an `ipaddr.IPv6` |
| `fromIpv4Mapped` | const | `out-of-scope` | `addr.isIPv4MappedAddress() ? addr.toIPv4Address() : undefined` | `toIPv4Address()` throws on a non-mapped address, hence the check; optional values are `T \| undefined` |
| `toCanonical` | function | `out-of-scope` | `const addr = ipaddr.process(s)` | Parses and unwraps an IPv4-mapped IPv6 address to IPv4 in one call. Do this before allow-list checks on `socket.remoteAddress`, which reports `::ffff:10.0.0.5` on dual-stack listeners |
| `inetAddressV4` | const | `platform` | `if (!isIPv4(host) \|\| !Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }` | With the class: `new SocketAddress({ address: host, port, family: 'ipv4' })`, which throws `ERR_INVALID_ADDRESS` / `ERR_SOCKET_BAD_PORT`. `SocketAddress` is from `node:net` (Node, Bun, Deno); elsewhere use the plain `{ host, port }` object |
| `inetAddressV6` | const | `platform` | `if (!isIPv6(host) \|\| !Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }` | A scope goes into the host text: `'fe80::1%eth0'` |
| `inetAddress` | const | `platform` | `if (!isIP(host) \|\| !Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }` | `BadAddress` is the app-defined `NamedError` failure from the `NetAddressError` row |
| `inetAddressUnsafe` | const | `platform` | `const ep = { host: '10.0.0.5', port: 5432 }` | An object literal |
| `inetAddressFromIpString` | const | `platform` | `if (!isIP(host) \|\| !Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }` | The same check; the host already is a string |
| `inetAddressFromIpStringUnsafe` | const | `platform` | `const ep = { host, port }` | Without the check |
| `inetAddressFromNativeUnsafe` | const | `platform` | `const peer = { host: socket.remoteAddress!, port: socket.remotePort! }` | Values that come from the runtime are already valid |
| `inetAddressFromHostString` | const | `platform` | `if (!isIP(host) \|\| !Number.isInteger(port) \|\| port < 0 \|\| port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }` | `isIP` accepts a zone suffix, and the socket API resolves a named zone itself, so no scope-id map is needed |
| `NetworkInterfaceAddress` | interface | `platform` | `os.NetworkInterfaceInfo` (`{ address, netmask, family, mac, internal, cidr, scopeid? }`) | The element type of `os.networkInterfaces()[name]` |
| `scopeIdFromInterface` | const | `platform` | `os.networkInterfaces().eth0?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid` | `undefined` when the interface has no scoped IPv6 address |
| `scopeIdsFromInterfaces` | const | `platform` | `new Map(Object.entries(os.networkInterfaces()).flatMap(([name, list]) => { const a = list?.find((a) => a.family === 'IPv6' && a.scopeid > 0); return a && a.family === 'IPv6' ? [[name, a.scopeid] as const] : [] }))` | Rarely needed: pass the zone by name |
| `inetAddressFromString` | const | `platform` | `const ep = parseHostPort(s); if (!ep \|\| !isIP(ep.host)) return fail(new BadAddress({ input: s }))` | `parseHostPort` is the helper in `net/Host#hostPortFromString`. No DNS involved: the host must be a literal |
| `inetAddressFromStringUnsafe` | const | `platform` | `const ep = parseHostPort('[::1]:8080')!` | `parseHostPort` is the helper in `net/Host#hostPortFromString` |
| `inetAddressFromInput` | const | `platform` | `const ep = typeof x === 'string' ? parseHostPort(x) : x; if (!ep \|\| !isIP(ep.host)) return fail(new BadAddress({ input: String(x) }))` | `parseHostPort` is the helper in `net/Host#hostPortFromString` |
| `inetAddressFromInputUnsafe` | const | `platform` | `const ep = typeof x === 'string' ? parseHostPort(x)! : x` | `parseHostPort` is the helper in `net/Host#hostPortFromString` |
| `formatHost` | const | `platform` | `ep.host` | The host text, zone included |
| `formatNativeHost` | const | `platform` | `ep.host` | Keep the zone by name (`'fe80::1%eth0'`) and there is nothing to translate for the native API |
| `formatMulticastInterface` | const | `platform` | `'::%' + ifaceName` for IPv6; the interface's IPv4 address string for IPv4 | What `node:dgram` expects |
| `formatInet` | const | `platform` | `ep.host.includes(':') ? '[' + ep.host + ']:' + ep.port : ep.host + ':' + ep.port` | Brackets around IPv6 |
| `formatUrlHost` | const | `platform` | `host.includes(':') ? '[' + host + ']' : host` | Brackets around IPv6 |
| `toUrl` | const | `platform` | `const url = URL.parse('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port)` | `null` for a zoned IPv6 host: WHATWG URLs have no zone syntax (upstream fails there too) |
| `formatUrl` | const | `platform` | `new URL('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port).origin` | `origin` is scheme plus host plus non-default port. A Unix socket prints as `'unix://' + path` |
| `formatUrlUnsafe` | const | `platform` | `new URL('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port).origin` | The constructor throws; that is the unsafe form |
| `formatUrlHostString` | const | `platform` | `host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host` | Idempotent bracket-adding |
| `unixPathAddress` | const | `platform` | `const target = { path: '/run/app.sock' }` | An object literal |
| `formatUnixPath` | const | `platform` | `'unix://' + target.path` | For display |
| `socketAddressFromInput` | const | `platform` | `const target = typeof x === 'string' ? parseHostPort(x) : x; if (!target) return fail(new BadAddress({ input: String(x) }))` | `parseHostPort` is the helper in `net/Host#hostPortFromString`. Objects with `path` pass through |
| `socketAddressFromInputUnsafe` | const | `platform` | `const target = typeof x === 'string' ? parseHostPort(x)! : x` | `parseHostPort` is the helper in `net/Host#hostPortFromString` |
| `formatSocketAddress` | const | `platform` | `'path' in target ? target.path : (target.host.includes(':') ? '[' + target.host + ']' : target.host) + ':' + target.port` | For logs |

## You already have this

One hundred and twenty-nine exports about addresses, a third of them the same parser with a different way of reporting failure.

**Already in the language or runtime** (`platform`, 81)

- `NetAddress.Ipv4Octets` (type) → `readonly [number, number, number, number]` (`addr.octets` on an `ipaddr.IPv4`)
- `NetAddress.Ipv6Segments` (type) → `readonly number[]` of length 8 (`addr.parts` on an `ipaddr.IPv6`)
- `NetAddress.MacAddressOctets` (type) → `readonly [number, number, number, number, number, number]`
- `NetAddress.Ipv4AddressInput` (type) → `string`
- `NetAddress.Ipv6AddressInput` (type) → `string`
- `NetAddress.IpAddressInput` (type) → `string`
- `NetAddress.ScopedIpv6Literal` (type) → `string` such as `'fe80::1%eth0'`; parsed: `ipaddr.parse(s).zoneId === 'eth0'`
- `NetAddress.ScopedIpv6LiteralInput` (type) → `string`
- `NetAddress.MacAddress` (interface) → `string` such as `'aa:bb:cc:dd:ee:ff'`
- `NetAddress.MacAddressInput` (type) → `string`
- `NetAddress.InetAddressV4` (interface) → `{ host: '10.0.0.5', port: 5432 }`; as a validated object `new SocketAddress({ address: '10.0.0.5', port: 5432, family: 'ipv4' })`
- `NetAddress.InetAddressV6` (interface) → `{ host: 'fe80::1%eth0', port: 5432 }`; or `new SocketAddress({ address: '2001:db8::1', port: 5432, family: 'ipv6' })`
- `NetAddress.InetAddress` (type) → `type Endpoint = { host: string; port: number }`
- `NetAddress.InetAddressParts` (interface) → `{ address: string; port: number; family: 'ipv4' | 'ipv6' }` (`SocketAddressInitOptions` in `node:net`)
- `NetAddress.InetAddressInput` (type) → `string | { host: string; port: number }`
- `NetAddress.UnixPathAddress` (interface) → `{ path: string }`
- `NetAddress.SocketAddress` (type) → `type Target = { host: string; port: number } | { path: string }`
- `NetAddress.UnixPathAddressParts` (interface) → `{ path: string }`
- `NetAddress.IpFamily` (type) → `'IPv4' | 'IPv6'` (as in `os.networkInterfaces()`); `isIP(s)` returns `4`, `6` or `0`
- `NetAddress.MulticastInterface` (type) → `string`: the interface's IPv4 address, or `'::%eth1'` for IPv6, as passed to `socket.setMulticastInterface(…)` and `socket.addMembership(group, iface)` of `node:dgram`
- `NetAddress.isIpv4Address` → `isIPv4(s)` from `node:net`; portable `ipaddr.IPv4.isValidFourPartDecimal(s)`; on a parsed value `addr.kind() === 'ipv4'`
- `NetAddress.isIpv6Address` → `isIPv6(s)` from `node:net`; portable `ipaddr.IPv6.isValid(s)`; on a parsed value `addr.kind() === 'ipv6'`
- `NetAddress.isIpAddress` → `isIP(s) !== 0` from `node:net`; portable `ipaddr.IPv4.isValidFourPartDecimal(s) || ipaddr.IPv6.isValid(s)`
- `NetAddress.width` → `addr.kind() === 'ipv4' ? 32 : 128`
- `NetAddress.familyOf` → `isIP(s)` (`4` or `6`); on a parsed value `addr.kind()`
- `NetAddress.isFamily` → `isIP(s) === 6`; on a parsed value `addr instanceof ipaddr.IPv6`
- `NetAddress.isMacAddress` → `/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(s)`
- `NetAddress.isInetAddressV4` → `isIPv4(ep.host)`; with the class `SocketAddress.isSocketAddress(x) && x.family === 'ipv4'`
- `NetAddress.isInetAddressV6` → `isIPv6(ep.host)`; with the class `SocketAddress.isSocketAddress(x) && x.family === 'ipv6'`
- `NetAddress.isInetAddress` → `'host' in target && isIP(target.host) !== 0`
- `NetAddress.isUnixPathAddress` → `'path' in target`
- `NetAddress.isSocketAddress` → `'path' in x || ('host' in x && 'port' in x)`
- `NetAddress.ipv4Loopback` → `'127.0.0.1'`
- `NetAddress.ipv6Loopback` → `'::1'`
- `NetAddress.loopbackAddresses` → `['127.0.0.1', '::1']`
- `NetAddress.ipv4Unspecified` → `'0.0.0.0'`
- `NetAddress.ipv6Unspecified` → `'::'`
- `NetAddress.ipv4Broadcast` → `'255.255.255.255'`
- `NetAddress.ipv4FromOctets` → `if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return fail(new BadAddress({ input: octets.join('.') })); const ip = octets.join('.')`
- `NetAddress.macAddressFromOctets` → `octets.map((o) => o.toString(16).padStart(2, '0')).join(':')`
- `NetAddress.macAddressFromString` → `if (!/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(s)) return fail(new BadAddress({ input: s })); const mac = s.toLowerCase()`
- `NetAddress.macAddressFromStringUnsafe` → `const mac = 'aa:bb:cc:dd:ee:ff'`
- `NetAddress.macAddressFromInput` → `const mac = typeof x === 'string' ? x.toLowerCase() : x.map((o) => o.toString(16).padStart(2, '0')).join(':')` after the check above
- `NetAddress.macAddressFromInputUnsafe` → `const mac = typeof x === 'string' ? x.toLowerCase() : x.map((o) => o.toString(16).padStart(2, '0')).join(':')`
- `NetAddress.ipv4ToOctets` → `s.split('.').map(Number)`; on a parsed value `addr.octets`
- `NetAddress.macAddressToOctets` → `mac.split(':').map((h) => parseInt(h, 16))`
- `NetAddress.formatMacAddress` → `mac.toLowerCase()`
- `NetAddress.isMacBroadcast` → `mac.toLowerCase() === 'ff:ff:ff:ff:ff:ff'`
- `NetAddress.isMacMulticast` → `(parseInt(mac.slice(0, 2), 16) & 1) === 1`
- `NetAddress.isMacUnicast` → `(parseInt(mac.slice(0, 2), 16) & 1) === 0`
- `NetAddress.isMacLocallyAdministered` → `(parseInt(mac.slice(0, 2), 16) & 2) !== 0`
- `NetAddress.isMacUniversallyAdministered` → `(parseInt(mac.slice(0, 2), 16) & 2) === 0`
- `NetAddress.inetAddressV4` → `if (!isIPv4(host) || !Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }`
- `NetAddress.inetAddressV6` → `if (!isIPv6(host) || !Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }`
- `NetAddress.inetAddress` → `if (!isIP(host) || !Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }`
- `NetAddress.inetAddressUnsafe` → `const ep = { host: '10.0.0.5', port: 5432 }`
- `NetAddress.inetAddressFromIpString` → `if (!isIP(host) || !Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }`
- `NetAddress.inetAddressFromIpStringUnsafe` → `const ep = { host, port }`
- `NetAddress.inetAddressFromNativeUnsafe` → `const peer = { host: socket.remoteAddress!, port: socket.remotePort! }`
- `NetAddress.inetAddressFromHostString` → `if (!isIP(host) || !Number.isInteger(port) || port < 0 || port > 65535) return fail(new BadAddress({ input: host + ':' + port })); const ep = { host, port }`
- `NetAddress.NetworkInterfaceAddress` (interface) → `os.NetworkInterfaceInfo` (`{ address, netmask, family, mac, internal, cidr, scopeid? }`)
- `NetAddress.scopeIdFromInterface` → `os.networkInterfaces().eth0?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid`
- `NetAddress.scopeIdsFromInterfaces` → `new Map(Object.entries(os.networkInterfaces()).flatMap(([name, list]) => { const a = list?.find((a) => a.family === 'IPv6' && a.scopeid > 0); return a && a.family === 'IPv6' ? [[name, a.scopeid] as const] : [] }))`
- `NetAddress.inetAddressFromString` → `const ep = parseHostPort(s); if (!ep || !isIP(ep.host)) return fail(new BadAddress({ input: s }))`
- `NetAddress.inetAddressFromStringUnsafe` → `const ep = parseHostPort('[::1]:8080')!`
- `NetAddress.inetAddressFromInput` → `const ep = typeof x === 'string' ? parseHostPort(x) : x; if (!ep || !isIP(ep.host)) return fail(new BadAddress({ input: String(x) }))`
- `NetAddress.inetAddressFromInputUnsafe` → `const ep = typeof x === 'string' ? parseHostPort(x)! : x`
- `NetAddress.formatHost` → `ep.host`
- `NetAddress.formatNativeHost` → `ep.host`
- `NetAddress.formatMulticastInterface` → `'::%' + ifaceName` for IPv6; the interface's IPv4 address string for IPv4
- `NetAddress.formatInet` → `ep.host.includes(':') ? '[' + ep.host + ']:' + ep.port : ep.host + ':' + ep.port`
- `NetAddress.formatUrlHost` → `host.includes(':') ? '[' + host + ']' : host`
- `NetAddress.toUrl` → `const url = URL.parse('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port)`
- `NetAddress.formatUrl` → `new URL('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port).origin`
- `NetAddress.formatUrlUnsafe` → `new URL('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port).origin`
- `NetAddress.formatUrlHostString` → `host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host`
- `NetAddress.unixPathAddress` → `const target = { path: '/run/app.sock' }`
- `NetAddress.formatUnixPath` → `'unix://' + target.path`
- `NetAddress.socketAddressFromInput` → `const target = typeof x === 'string' ? parseHostPort(x) : x; if (!target) return fail(new BadAddress({ input: String(x) }))`
- `NetAddress.socketAddressFromInputUnsafe` → `const target = typeof x === 'string' ? parseHostPort(x)! : x`
- `NetAddress.formatSocketAddress` → `'path' in target ? target.path : (target.host.includes(':') ? '[' + target.host + ']' : target.host) + ':' + target.port`

**The concept is gone; write this instead** (`not-needed`, 14)

- `NetAddress.MulticastAddress` (type) → `ipaddr.parse(s).range() === 'multicast'`
- `NetAddress.UnicastAddress` (type) → `!['multicast', 'unspecified', 'broadcast'].includes(ipaddr.parse(s).range())`
- `NetAddress.BroadcastAddress` (type) → `s === '255.255.255.255'`
- `NetAddress.LoopbackAddress` (type) → `ipaddr.parse(s).range() === 'loopback'`
- `NetAddress.LinkLocalAddress` (type) → `ipaddr.parse(s).range() === 'linkLocal'`
- `NetAddress.UnspecifiedAddress` (type) → `s === '0.0.0.0' || ipaddr.parse(s).range() === 'unspecified'`
- `NetAddress.PrivateAddress` (type) → `ipaddr.parse(s).range() === 'private'`
- `NetAddress.UniqueLocalAddress` (type) → `ipaddr.parse(s).range() === 'uniqueLocal'`
- `NetAddress.LocallyAdministeredAddress` (type) → `(parseInt(mac.slice(0, 2), 16) & 2) !== 0`
- `NetAddress.UniversallyAdministeredAddress` (type) → `(parseInt(mac.slice(0, 2), 16) & 2) === 0`
- `NetAddress.SocketAddress` (namespace) → Nothing to write: the input type is the union `string | Target`
- `NetAddress.Family` (type) → Nothing to write: `addr instanceof ipaddr.IPv4` narrows
- `NetAddress.FamilyAddress` (type) → Nothing to write: `ipaddr.IPv4.parse` returns `ipaddr.IPv4`, `ipaddr.IPv6.parse` returns `ipaddr.IPv6`
- `NetAddress.Inet` (type) → Nothing to write: `{ host: string; port: number }` covers both families

**Not ours to ship; write or use this instead** (`out-of-scope`, 33)

- `NetAddress.Ipv4Address` (interface) → `ipaddr.IPv4` (from `ipaddr.parse('192.168.1.10')`); carried as the string `'192.168.1.10'`
- `NetAddress.Ipv6Address` (interface) → `ipaddr.IPv6` (from `ipaddr.parse('2001:db8::1')`); carried as its canonical string
- `NetAddress.IpAddress` (type) → `ipaddr.IPv4 | ipaddr.IPv6`
- `NetAddress.ipv4FromBytesUnsafe` → `ipaddr.fromByteArray([...bytes])`
- `NetAddress.ipv6FromBytesUnsafe` → `ipaddr.fromByteArray([...bytes])`
- `NetAddress.ipv6FromSegments` → `const addr = new ipaddr.IPv6(parts)`
- `NetAddress.ipv4FromString` → `if (!ipaddr.IPv4.isValidFourPartDecimal(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv4.parse(s)`
- `NetAddress.ipv6FromString` → `if (!ipaddr.IPv6.isValid(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)`
- `NetAddress.ipFromString` → `if (isIP(s) === 0) return fail(new BadAddress({ input: s })); const addr = ipaddr.parse(s)`
- `NetAddress.ipFromStringUnsafe` → `const addr = ipaddr.parse('10.0.0.5')`
- `NetAddress.ipFromInput` → `const addr = typeof x === 'string' ? ipaddr.parse(x) : ipaddr.fromByteArray([...x])` after `isIP(x) !== 0` for strings
- `NetAddress.ipFromInputUnsafe` → `const addr = typeof x === 'string' ? ipaddr.parse(x) : ipaddr.fromByteArray([...x])`
- `NetAddress.ipv4FromInput` → `if (!ipaddr.IPv4.isValidFourPartDecimal(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv4.parse(s)`
- `NetAddress.ipv6FromInput` → `if (!ipaddr.IPv6.isValid(s)) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)`
- `NetAddress.isScopedIpv6Literal` → `ipaddr.IPv6.isValid(s) && ipaddr.IPv6.parse(s).zoneId !== undefined`
- `NetAddress.scopedIpv6LiteralFromString` → `if (!ipaddr.IPv6.isValid(s) || !s.includes('%')) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)`
- `NetAddress.scopedIpv6LiteralFromInput` → `if (!ipaddr.IPv6.isValid(s) || !s.includes('%')) return fail(new BadAddress({ input: s })); const addr = ipaddr.IPv6.parse(s)`
- `NetAddress.ipv6ToSegments` → `ipaddr.IPv6.parse(s).parts`
- `NetAddress.ipv6ToOctets` → `ipaddr.IPv6.parse(s).toByteArray()`
- `NetAddress.match` → `addr instanceof ipaddr.IPv4 ? onV4(addr) : onV6(addr)`
- `NetAddress.formatIp` → `ipaddr.parse(s).toString()`
- `NetAddress.isUnspecified` → `ipaddr.parse(s).range() === 'unspecified'`
- `NetAddress.isLoopback` → `ipaddr.parse(s).range() === 'loopback'`
- `NetAddress.isMulticast` → `ipaddr.parse(s).range() === 'multicast'`; MAC: `(parseInt(mac.slice(0, 2), 16) & 1) === 1`
- `NetAddress.isBroadcast` → `ipaddr.parse(s).range() === 'broadcast'`; MAC: `mac.toLowerCase() === 'ff:ff:ff:ff:ff:ff'`
- `NetAddress.isUnicast` → `!['multicast', 'unspecified', 'broadcast'].includes(ipaddr.parse(s).range())`
- `NetAddress.isLinkLocal` → `ipaddr.parse(s).range() === 'linkLocal'`
- `NetAddress.isPrivate` → `ipaddr.parse(s).range() === 'private'`
- `NetAddress.isUniqueLocal` → `ipaddr.parse(s).range() === 'uniqueLocal'`
- `NetAddress.isIpv4Mapped` → `addr instanceof ipaddr.IPv6 && addr.isIPv4MappedAddress()`
- `NetAddress.toIpv4Mapped` → `ipaddr.IPv4.parse(s).toIPv4MappedAddress()`
- `NetAddress.fromIpv4Mapped` → `addr.isIPv4MappedAddress() ? addr.toIPv4Address() : undefined`
- `NetAddress.toCanonical` → `const addr = ipaddr.process(s)`

**Provided or proposed by better-effect, or still open** (1)

- `NetAddress.NetAddressError` → `class BadAddress extends NamedError('BadAddress')<{ input: string }> {}` (`core`)

## Use these instead

`NetAddress.ipv4Loopback`: `'127.0.0.1'`, exported, documented and versioned.

- Nothing to install: `isIP`, `isIPv4`, `isIPv6`, `SocketAddress`, `BlockList` from `node:net`; `os.networkInterfaces()`; `URL`
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): parse, validate and classify IPv4 and IPv6 addresses; bytes, zones and IPv4-mapped conversion. Fits because: small, no dependencies, every target runtime; `isValid` + `parse` map directly onto the typed-failure pattern.
- [ip-address](https://www.npmjs.com/package/ip-address): `Address4` / `Address6` classes with bigint and subnet arithmetic. Fits because: the alternative when you need address arithmetic rather than classification.
- [request-filtering-agent](https://www.npmjs.com/package/request-filtering-agent): blocks requests to private, loopback and link-local addresses at connect time. Fits because: the correct place for the check most `isPrivate` calls exist for.

## Notes and gaps

- `ipaddr` is the default export of `ipaddr.js` (`import ipaddr from 'ipaddr.js'`). `isIP`, `isIPv4`, `isIPv6`, `SocketAddress` come from `node:net`, `os` is `node:os`. Rows are marked `platform` when a built-in or a plain expression is enough and `out-of-scope` when the library does the work.
- Why strings: every consumer of an address (`net.connect`, `fetch`, `dgram`, drivers, config files, logs) takes text. A parsed object is useful for the few lines that classify or compare, so it is created there and not carried through signatures.
- The ten refinement types (an address *proven* loopback, private, …) have no counterpart by design (QG-01): the proof is a boolean expression on the line that needs it. Each is listed with that expression.
- Do not use `net.SocketAddress.parse('host:port')` for parsing endpoints: it is built on URL parsing and drops port 80 (observed on Node 24: the result has `port: 0`). The `parseHostPort` helper in `net/Host` avoids this.
- Upstream's value objects implement structural equality and hashing. Canonical strings give the same for free: `ipaddr.parse(a).toString() === ipaddr.parse(b).toString()`, and they work as `Map`/`Set` keys.
- MAC handling has no library pick because the six expressions above are the whole feature.

---
<!-- file: api/packages/effect/net/index.md -->

# packages/effect/net/index → better-effect

Upstream purpose: Barrel of the `effect/net` subpath: re-exports six modules as namespaces. Together they model IP, MAC and socket addresses, CIDR interfaces and networks, hosts and host/port pairs, and DNS (records, a resolver service, address resolution) as branded immutable values with result-returning parsers.

Module disposition: out-of-scope → the runtime (`node:net`, `node:dns/promises`, `node:os`, `URL`) plus an address parser (`ipaddr.js`, `cidr-tools`) where arithmetic or classification is needed; no `@better-effect/net` package

Package fate: out of scope (the `effect/net` subpath of the `effect` package). Network address parsing and DNS are a utility area with no recipe in G2 and no connection to what better-effect is for (typed errors, typed deps, structured concurrency). The runtime already validates addresses, resolves names and lists interfaces (DL-03, C-03), and small maintained parsers cover CIDR arithmetic and special-range classification. better-effect contributes the usual pieces only: a `NamedError` `BadAddress` / `DnsError` through `fail` and `airlock` (`@better-effect/core`), validators through `decode` (`@better-effect/schema`), and deps for the functions tests need to fake. Docs page suggestion: "Network addresses and DNS: use the runtime, bring a parser"

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AddressResolver` | namespace-re-export | `platform` | `await lookup(host, { all: true })` from `node:dns/promises`, or simply `net.connect({ host, port, signal })` | See `net/AddressResolver` |
| `Dns` | namespace-re-export | `platform` | `import { lookup, resolveMx, resolveTxt, reverse, Resolver } from 'node:dns/promises'` | See `net/Dns` |
| `Host` | namespace-re-export | `platform` | `string` hosts, `{ host, port }` endpoints, `domainToASCII` from `node:url`, `isIP` from `node:net` | See `net/Host` |
| `IpInterface` | namespace-re-export | `out-of-scope` | `ipaddr.parseCIDR('192.168.1.10/24')` from `ipaddr.js` | See `net/IpInterface` |
| `IpNetwork` | namespace-re-export | `out-of-scope` | `normalizeCidr`, `containsCidr`, `overlapCidr` from `cidr-tools`; `new BlockList()` from `node:net` | See `net/IpNetwork` |
| `NetAddress` | namespace-re-export | `out-of-scope` | `isIP(s)` from `node:net`; `ipaddr.parse(s).range()` from `ipaddr.js` | See `net/NetAddress` |

## You already have this

A networking type library inside an effect system. The sockets it describes take strings.

**Already in the language or runtime** (`platform`, 3)

- `index.AddressResolver` → `await lookup(host, { all: true })` from `node:dns/promises`, or simply `net.connect({ host, port, signal })`
- `index.Dns` → `import { lookup, resolveMx, resolveTxt, reverse, Resolver } from 'node:dns/promises'`
- `index.Host` → `string` hosts, `{ host, port }` endpoints, `domainToASCII` from `node:url`, `isIP` from `node:net`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `index.IpInterface` → `ipaddr.parseCIDR('192.168.1.10/24')` from `ipaddr.js`
- `index.IpNetwork` → `normalizeCidr`, `containsCidr`, `overlapCidr` from `cidr-tools`; `new BlockList()` from `node:net`
- `index.NetAddress` → `isIP(s)` from `node:net`; `ipaddr.parse(s).range()` from `ipaddr.js`

## Use these instead

`effect/net`: 257 exports so that an IP address can have a `name`.

- Nothing to install: `node:net`, `node:dns/promises`, `node:os`, `node:url` on Node, Bun and Deno; `URL` and `fetch` (DNS-over-HTTPS) everywhere
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): IP address parsing, validation and special-range classification. Fits because: small, dependency-free, portable to browsers and edge runtimes.
- [cidr-tools](https://www.npmjs.com/package/cidr-tools): CIDR normalization, containment, overlap, merge. Fits because: strings in, strings and booleans out.
- [tangerine](https://www.npmjs.com/package/tangerine): DNS-over-HTTPS resolver with the `dns.promises.Resolver` interface. Fits because: for runtimes without a system resolver, same method names as the built-in.

## Notes and gaps

- Package fate recorded on this row: out of scope, with recipes. All 257 exports of the seven net modules have their own rows.
- Portability (C-02): `node:net` and `node:dns` exist on Node, Bun and Deno, and partly on Cloudflare Workers through Node compatibility. Code that must also run in browsers uses the `ipaddr.js` spellings shown beside each Node one; browsers cannot open sockets or query DNS anyway.
- No new proposal and no open question from this package. If the team later wants address validators for `@better-effect/config` (for example a ready-made `hostPort` or `cidr` schema), that would be a `@better-effect/config` or `@better-effect/schema` discussion; it is noted here so the idea is not lost, and nothing in this batch depends on it.
