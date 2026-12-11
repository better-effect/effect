# Conversion bundle C24-effect-observability-01 (effect/observability (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/observability/Otlp.md -->

# packages/effect/observability/Otlp → better-effect

Upstream purpose: One-call setup that turns on OTLP export for all three signals at once: given a base URL it derives the `/v1/logs`, `/v1/metrics` and `/v1/traces` endpoints and combines the three per-signal layers, sharing resource, headers, compression, queue and batch limits. Variants fix the wire encoding (JSON or protobuf) or read everything from the standard `OTEL_*` environment variables.

Module disposition: standard → `NodeSDK` from `@opentelemetry/sdk-node` with OTLP exporters, started at the composition root (CC-07, ST-16)

Package fate: see package summary (`observability/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `standard` | `const sdk = new NodeSDK({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: base + '/v1/traces' }))], metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url: base + '/v1/metrics' }) })], logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: base + '/v1/logs' }))] }); sdk.start()` | Full sketch in `observability/index`. Nothing is provided to ops; the SDK registers itself behind `@opentelemetry/api` |
| `layerFromConfig` | const | `standard` | `new NodeSDK().start()` with `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OTEL_TRACES_EXPORTER=otlp` (and the metrics/logs equivalents) in the environment | The SDK reads the standard variables itself. Difference to know when migrating: upstream exports a signal only when `OTEL_<SIGNAL>_EXPORTER` explicitly contains `otlp`; the SDK follows the specification's defaults |
| `layerJson` | const | `open` | Q-C24-02. Today, on Node: `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'` (JSON over HTTP) passed to `NodeSDK` as in `layer` | Upstream's JSON variant needs only an HTTP client, which is why it also runs in browsers and Workers. `NodeSDK` does not. For the fetch-only runtimes G2 targets (the Workers recipe (`airlocks/workers.ts`), browsers), which setup do the docs recommend and CI test `@better-effect/opentelemetry` against: (a) `@opentelemetry/sdk-trace` / `@opentelemetry/sdk-trace` plus the OTLP HTTP exporter, flushed with `ctx.waitUntil(provider.forceFlush())`; (b) the runtime's native tracing only, no SDK; (c) a Workers-specific SDK named in the recipe docs? |
| `layerProtobuf` | const | `standard` | `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'` (likewise `exporter-metrics-otlp-proto`, `exporter-logs-otlp-proto`) | The encoding is chosen by the package you import, not by a service you provide |

## You already have this

**A standard already covers it** (`standard`, 3)

- `Otlp.layer` → `const sdk = new NodeSDK({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: base + '/v1/traces' }))], metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url: base + '/v1/metrics' }) })], logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: base + '/v1/logs' }))] }); sdk.start()`
- `Otlp.layerFromConfig` → `new NodeSDK().start()` with `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OTEL_TRACES_EXPORTER=otlp` (and the metrics/logs equivalents) in the environment
- `Otlp.layerProtobuf` → `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'` (likewise `exporter-metrics-otlp-proto`, `exporter-logs-otlp-proto`)

**Still open; what you write today** (`open`, 1)

- `Otlp.layerJson` → Q-C24-02. Today, on Node: `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'` (JSON over HTTP) passed to `NodeSDK` as in `layer`

## Use these instead

Three layers merged into one layer so that one more layer can provide the serializer. The SDK calls this "a constructor".

- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): all-signal SDK bootstrap, including `OTEL_*` variable handling. Fits because: one `start()`, one `shutdown()`; no part of it appears in an op signature
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): OTLP/HTTP JSON span exporter (`exporter-metrics-otlp-http`, `exporter-logs-otlp-http` for the other signals). Fits because: plain exporter objects you pass to the SDK
- [@opentelemetry/exporter-trace-otlp-proto](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-proto): the protobuf-encoded sibling. Fits because: same options, smaller payloads

## Notes and gaps

- Option mapping for `layer`: `headers` → exporter `headers`; `compression: 'gzip'` → exporter `compression: CompressionAlgorithm.GZIP` (from `@opentelemetry/otlp-exporter-base`); `maxBatchSize` / `maxQueueSize` / `*ExportInterval` → `BatchSpanProcessor` / `BatchLogRecordProcessor` options `maxExportBatchSize`, `maxQueueSize`, `scheduledDelayMillis` and reader option `exportIntervalMillis`; `concurrency` → exporter `concurrencyLimit`; `tracerSampler: { ratio, parentBased }` → `sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(ratio) })`; `metricsTemporality` → `temporalityPreference`; `shutdownTimeout` → exporter `timeoutMillis` plus your own bound: `await Promise.race([sdk.shutdown(), sleep(3000)])`.
- `onDrop` (a callback with the number of dropped items) has no direct SDK option: the batch processors report drops through the OTel diagnostics logger (`diag.setLogger(...)`). If a number is needed, count in a custom `SpanProcessor` wrapper.
- `tracerContext` (run code with the span installed in a foreign context) is the SDK's context manager: `NodeSDK` registers an `AsyncLocalStorage`-based one, so `trace.getActiveSpan()` works inside ops without help. See G3 BP-01 for AsyncContext.
- `loggerMergeWithExisting` / `loggerExcludeLogSpans` configure upstream's logger set and its log spans; neither concept exists here (no library logger, CC-07; Q-C09-06).
- Q-C24-02 is recorded on `layerJson` because that variant is the one whose reason to exist is "no SDK, any runtime".
- Open (`layerJson`): Upstream's JSON variant needs only an HTTP client, which is why it also runs in browsers and Workers. `NodeSDK` does not. For the fetch-only runtimes G2 targets (the Workers recipe (`airlocks/workers.ts`), browsers), which setup do the docs recommend and CI test `@better-effect/opentelemetry` against: (a) `@opentelemetry/sdk-trace` / `@opentelemetry/sdk-trace` plus the OTLP HTTP exporter, flushed with `ctx.waitUntil(provider.forceFlush())`; (b) the runtime's native tracing only, no SDK; (c) a Workers-specific SDK named in the recipe docs?

---
<!-- file: api/packages/effect/observability/OtlpExporter.md -->

# packages/effect/observability/OtlpExporter → better-effect

Upstream purpose: The shared engine under the three OTLP signals: a bounded in-memory queue with a `push` function, flushed on an interval or when a batch fills, sent by HTTP POST with optional gzip, a few concurrent requests, retry of transient failures (honouring `Retry-After` on 429), a temporary pause after a failed export, a drop callback when the queue is full, and a final time-boxed flush when the scope closes. A small registry service lets application code force a flush of every exporter.

Module disposition: standard → the SDK's batch processors and OTLP exporters: `BatchSpanProcessor`, `BatchLogRecordProcessor`, `PeriodicExportingMetricReader` over `OTLP*Exporter` (ST-16)

Package fate: see package summary (`observability/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Flusher` | class | `open` | Q-C24-01. Today: `await sdk.shutdown()` at exit; mid-run `await Promise.all([tracerProvider.forceFlush(), meterProvider.forceFlush(), loggerProvider.forceFlush()])` | Buffered telemetry is lost if the process ends before a flush, and serverless runtimes need a flush per invocation. Who owns that in better-effect: (a) nobody, the docs show the two lines above; (b) `runMain` in the process-main recipe (`airlocks/main.ts`) accepts cleanup, e.g. `runMain(main, { onShutdown: () => sdk.shutdown() })`; (c) `@better-effect/opentelemetry` exports a helper (`flushTelemetry()` calling `forceFlush` on the registered global providers) that the Lambda recipe (`airlocks/lambda.ts`) and the Workers recipe (`airlocks/workers.ts`) call after each invocation? R6: becomes `standard` once ⚑ D-25 (user-owned, open) is confirmed; the target already shows `sdk.shutdown()`. |
| `layerFlusher` | const | `not-needed` | Nothing to write; the providers created by the SDK already expose `forceFlush()` and `shutdown()` | No registry to provide: `NodeSDK` keeps the list (wiring is values, not layers: DL-02) |
| `make` | const | `standard` | `new BatchSpanProcessor(new OTLPTraceExporter({ url, headers, compression: CompressionAlgorithm.GZIP, concurrencyLimit: 4, timeoutMillis: 10_000 }), { maxQueueSize: 2048, maxExportBatchSize: 1000, scheduledDelayMillis: 5000 })` | For a signal or transport the exporters do not cover, implement the SDK interface: `class MyExporter implements SpanExporter { export(spans, done) { … } async shutdown() { … } }` |

## You already have this

**A standard already covers it** (`standard`, 1)

- `OtlpExporter.make` → `new BatchSpanProcessor(new OTLPTraceExporter({ url, headers, compression: CompressionAlgorithm.GZIP, concurrencyLimit: 4, timeoutMillis: 10_000 }), { maxQueueSize: 2048, maxExportBatchSize: 1000, scheduledDelayMillis: 5000 })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `OtlpExporter.layerFlusher` → Nothing to write; the providers created by the SDK already expose `forceFlush()` and `shutdown()`

**Still open; what you write today** (`open`, 1)

- `OtlpExporter.Flusher` → Q-C24-01. Today: `await sdk.shutdown()` at exit; mid-run `await Promise.all([tracerProvider.forceFlush(), meterProvider.forceFlush(), loggerProvider.forceFlush()])`

## Use these instead

A queue, a timer and a retry loop, written again because the existing ones spoke OpenTelemetry.

- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): `BatchSpanProcessor`, samplers, `SpanExporter` interface. Fits because: the batching queue with `forceFlush()` and `shutdown()` as promises
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): the HTTP sender with retry on retryable statuses, headers, gzip, timeout. Fits because: configured by an options object; no client service to provide
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): owns every processor and reader, so one `shutdown()` flushes all of them. Fits because: the registry upstream models as a service is just this object

## Notes and gaps

- Behaviour comparison for `make`: queue bound, batch size, interval, concurrency, gzip and headers all have SDK options (see row). Retry of transient failures and of 429/503 with `Retry-After` is built into the OTLP exporters. The "pause exporting for a while after a failure" behaviour has no switch in the SDK; exports simply fail and the next interval tries again.
- The exporter's own HTTP calls are not traced upstream (propagation is switched off for them); the SDK exporters do the same by suppressing tracing around their requests.
- A user-agent identifying the exporter and library version is added upstream; the SDK exporters set their own. Extra headers go in `headers` (static record or an async function, e.g. for rotating tokens).
- Q-C24-01 touches a user-owned area (what `runMain` and the serverless recipes do); it is recorded, not decided here.
- Open (`Flusher`): Buffered telemetry is lost if the process ends before a flush, and serverless runtimes need a flush per invocation. Who owns that in better-effect: (a) nobody, the docs show the two lines above; (b) `runMain` in the process-main recipe (`airlocks/main.ts`) accepts cleanup, e.g. `runMain(main, { onShutdown: () => sdk.shutdown() })`; (c) `@better-effect/opentelemetry` exports a helper (`flushTelemetry()` calling `forceFlush` on the registered global providers) that the Lambda recipe (`airlocks/lambda.ts`) and the Workers recipe (`airlocks/workers.ts`) call after each invocation? R6: becomes `standard` once ⚑ D-25 (user-owned, open) is confirmed; the target already shows `sdk.shutdown()`.

---
<!-- file: api/packages/effect/observability/OtlpLogger.md -->

# packages/effect/observability/OtlpLogger → better-effect

Upstream purpose: Builds a logger for upstream's logging system that converts each log event into an OTLP log record (severity from the log level, message as body, annotations and log spans as attributes, fiber id, trace and span ids of the current span) and pushes it into the batch exporter. Layers install it next to, or instead of, the existing loggers, optionally configured from `OTEL_*` variables.

Module disposition: standard → OpenTelemetry Logs: `BatchLogRecordProcessor` + `OTLPLogExporter` in the SDK; records come from the application's logger (bridged) or from `logs.getLogger(name).emit(…)` (CC-07)

Package fate: see package summary (`observability/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `standard` | `const log = logs.getLogger('billing'); log.emit({ severityNumber: SeverityNumber.INFO, body: 'charged', attributes: { orderId } })` with `new BatchLogRecordProcessor(new OTLPLogExporter({ url }))` registered; or keep `deps.log` (pino) and add `pino-opentelemetry-transport` | The SDK stamps trace and span ids from the active context. Whether ops get a logger from anywhere but `deps` is Q-C09-06 (currently: no ambient logger) |
| `layer` | const | `standard` | `new NodeSDK({ logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url, headers }))] }).start()` | "Merge with existing loggers" is: your app logger keeps writing wherever it writes |
| `layerFromConfig` | const | `standard` | `new NodeSDK().start()` with `OTEL_LOGS_EXPORTER=otlp` and `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` (or the shared `OTEL_EXPORTER_OTLP_ENDPOINT`); batch tuning via `OTEL_BLRP_*` | Standard variables, read by the SDK |
| `LogsData` | interface | `standard` | `ReadableLogRecord[]` from `@opentelemetry/sdk-logs`, as handed to `LogRecordExporter.export(records, done)` | The OTLP envelope (resource → scope → records) is built by the exporter; you never assemble it |

## You already have this

**A standard already covers it** (`standard`, 4)

- `OtlpLogger.make` → `const log = logs.getLogger('billing'); log.emit({ severityNumber: SeverityNumber.INFO, body: 'charged', attributes: { orderId } })` with `new BatchLogRecordProcessor(new OTLPLogExporter({ url }))` registered; or keep `deps.log` (pino) and add `pino-opentelemetry-transport`
- `OtlpLogger.layer` → `new NodeSDK({ logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url, headers }))] }).start()`
- `OtlpLogger.layerFromConfig` → `new NodeSDK().start()` with `OTEL_LOGS_EXPORTER=otlp` and `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` (or the shared `OTEL_EXPORTER_OTLP_ENDPOINT`); batch tuning via `OTEL_BLRP_*`
- `OtlpLogger.LogsData` → `ReadableLogRecord[]` from `@opentelemetry/sdk-logs`, as handed to `LogRecordExporter.export(records, done)`

## Use these instead

A logger backend for a logger better-effect does not have. Half the work was done by deleting the other half.

- [@opentelemetry/api-logs](https://www.npmjs.com/package/@opentelemetry/api-logs): the Logs API: `logs.getLogger(name).emit({ severityNumber, body, attributes })`. Fits because: same no-op-until-registered contract as traces and metrics
- [@opentelemetry/sdk-logs](https://www.npmjs.com/package/@opentelemetry/sdk-logs): `LoggerProvider`, `BatchLogRecordProcessor`, in-memory exporter for tests. Fits because: batching and flush as plain promises
- [@opentelemetry/exporter-logs-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-logs-otlp-http): OTLP/HTTP log exporter. Fits because: one options object
- [pino-opentelemetry-transport](https://www.npmjs.com/package/pino-opentelemetry-transport): ships `pino` records to OTLP from a worker thread. Fits because: keep the logger you already pass in deps; trace ids come from the active span

## Notes and gaps

- CC-07: no bespoke logger. An op logs through whatever logger its deps declare (`deps: { log: Log }`, C10 `Logger`), and that logger decides where records go. Two ways to reach OTLP: (1) emit OTel log records directly through `@opentelemetry/api-logs`; (2) keep a logging library and attach its OTel transport or instrumentation, which also injects `trace_id` / `span_id`.
- Severity mapping is the one already recorded in C12 `LogLevel`: level names → `SeverityNumber` (`TRACE` 1, `DEBUG` 5, `INFO` 9, `WARN` 13, `ERROR` 17, `FATAL` 21).
- Upstream attaches the fiber id and the fiber's log spans to every record. There are no fibers (DL-01); correlation is the trace and span id, and timing is the span.
- A failure logged upstream carries the rendered cause; here log the `NamedError` failure itself: `log.emit({ severityNumber: SeverityNumber.ERROR, body: e.message, attributes: { 'error.type': e.name } })`, or `span.recordException(e)` when a span is active.

---
<!-- file: api/packages/effect/observability/OtlpMetrics.md -->

# packages/effect/observability/OtlpMetrics → better-effect

Upstream purpose: Starts a periodic job that snapshots upstream's metric registry, converts counters, gauges, histograms, summaries and frequency tables into OTLP metric data (cumulative, or delta by remembering the previous snapshot) and posts it to an OTLP metrics endpoint. Layers start it, optionally configured from `OTEL_*` variables.

Module disposition: standard → `PeriodicExportingMetricReader` + `OTLPMetricExporter` from the OpenTelemetry SDK, reading instruments created with `@opentelemetry/api` (CC-07; C10 `Metric`)

Package fate: see package summary (`observability/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AggregationTemporality` | type | `standard` | `AggregationTemporalityPreference.DELTA` / `.CUMULATIVE` on the exporter (`@opentelemetry/exporter-metrics-otlp-http`); the data type is `AggregationTemporality` from `@opentelemetry/sdk-metrics` | Same two values; a third preference (`LOWMEMORY`) exists in the SDK |
| `make` | const | `standard` | `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url, headers, temporalityPreference: AggregationTemporalityPreference.CUMULATIVE }), exportIntervalMillis: 10_000 })` | Nothing to snapshot by hand: the reader collects from every meter |
| `layer` | const | `standard` | `new NodeSDK({ metricReaders: [reader] }).start()` | Registers the global meter provider that `metrics.getMeter()` resolves to |
| `layerFromConfig` | const | `standard` | `new NodeSDK().start()` with `OTEL_METRICS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, `OTEL_METRIC_EXPORT_INTERVAL`, `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | Standard variables, read by the SDK |
| `MetricsData` | interface | `standard` | `ResourceMetrics` from `@opentelemetry/sdk-metrics`: `const { resourceMetrics } = await reader.collect()` | What a `PushMetricExporter` receives; the OTLP envelope is built by the exporter |

## You already have this

**A standard already covers it** (`standard`, 5)

- `OtlpMetrics.AggregationTemporality` → `AggregationTemporalityPreference.DELTA` / `.CUMULATIVE` on the exporter (`@opentelemetry/exporter-metrics-otlp-http`); the data type is `AggregationTemporality` from `@opentelemetry/sdk-metrics`
- `OtlpMetrics.make` → `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url, headers, temporalityPreference: AggregationTemporalityPreference.CUMULATIVE }), exportIntervalMillis: 10_000 })`
- `OtlpMetrics.layer` → `new NodeSDK({ metricReaders: [reader] }).start()`
- `OtlpMetrics.layerFromConfig` → `new NodeSDK().start()` with `OTEL_METRICS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, `OTEL_METRIC_EXPORT_INTERVAL`, `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE`
- `OtlpMetrics.MetricsData` → `ResourceMetrics` from `@opentelemetry/sdk-metrics`: `const { resourceMetrics } = await reader.collect()`

## Use these instead

Converts a private metrics registry into OpenTelemetry on a timer. Or: create the instruments in OpenTelemetry and skip the timer.

- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): meter provider, periodic reader, views, temporality. Fits because: collection and delta bookkeeping are the reader's job, not yours
- [@opentelemetry/exporter-metrics-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-metrics-otlp-http): OTLP/HTTP metric exporter with a temporality preference. Fits because: one options object; `-proto` sibling for protobuf
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `metrics.getMeter(name).createCounter(…)` in application code. Fits because: instruments are module-level constants updated with a synchronous call (C10)

## Notes and gaps

- Instrument mapping is in C10 `Metric`: counter → `createCounter` / `createUpDownCounter`, gauge → `createGauge` / observable gauge, histogram → `createHistogram`, frequency → counter with an attribute, summary → histogram (quantiles in the backend).
- Upstream derives the OTLP unit from a `unit` / `time_unit` attribute on the metric; in OTel the unit is an instrument option: `meter.createHistogram('http.duration', { unit: 'ms' })`.
- Upstream's instrumentation scope for metrics is the service name; in OTel it is the meter name you pass to `metrics.getMeter('billing')`.
- Whether `@better-effect/opentelemetry` records per-op metrics automatically is the existing Q-C10-01; nothing in this module changes that question.

---
<!-- file: api/packages/effect/observability/OtlpProxy.md -->

# packages/effect/observability/OtlpProxy → better-effect

Upstream purpose: A relay for browser telemetry: POST routes `/v1/traces`, `/v1/logs` and `/v1/metrics` on the application's HTTP router that forward the raw OTLP body (JSON or protobuf) to a collector, adding server-side headers such as credentials. It checks the content type, limits the body size (10 MiB by default), applies a timeout, maps upstream failures to 502 / 504, passes `Retry-After` back, and does not trace its own forwarding request.

Module disposition: out-of-scope → a forwarding route in the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (`proxy` from `hono/proxy`, `@fastify/http-proxy`), or no application code at all: the OpenTelemetry Collector's OTLP/HTTP receiver with CORS

Package fate: see package summary (`observability/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Signal` | type | `platform` | `type Signal = 'traces' \| 'logs' \| 'metrics'` | A string union |
| `make` | const | `out-of-scope` | `const relay = (signal: Signal) => async (c: Context) => proxy(collector + '/v1/' + signal, { method: 'POST', body: await c.req.arrayBuffer(), headers: { 'content-type': c.req.header('content-type') ?? '', authorization: token }, signal: AbortSignal.timeout(10_000) })` | `proxy` from `hono/proxy`. Credentials stay on the server; the browser never sees them |
| `layer` | const | `out-of-scope` | `for (const s of ['traces', 'logs', 'metrics'] as const) app.post('/otlp/v1/' + s, bodyLimit({ maxSize: 10 * 1024 * 1024 }), relay(s))` | Or run the Collector with an OTLP/HTTP receiver and `cors.allowed_origins`, and delete the route |
| `layerFromConfig` | const | `out-of-scope` | `const collector = process.env.OTEL_EXPORTER_OTLP_ENDPOINT`; mount the routes only `if (collector)` | Same variables the exporters use; read them through `@better-effect/config` if the app already does |

## You already have this

**The platform already does it** (`platform`, 1)

- `OtlpProxy.Signal` → `type Signal = 'traces' | 'logs' | 'metrics'`

**Not our product area; write this instead** (`out-of-scope`, 3)

- `OtlpProxy.make` → `const relay = (signal: Signal) => async (c: Context) => proxy(collector + '/v1/' + signal, { method: 'POST', body: await c.req.arrayBuffer(), headers: { 'content-type': c.req.header('content-type') ?? '', authorization: token }, signal: AbortSignal.timeout(10_000) })`
- `OtlpProxy.layer` → `for (const s of ['traces', 'logs', 'metrics'] as const) app.post('/otlp/v1/' + s, bodyLimit({ maxSize: 10 * 1024 * 1024 }), relay(s))`
- `OtlpProxy.layerFromConfig` → `const collector = process.env.OTEL_EXPORTER_OTLP_ENDPOINT`; mount the routes only `if (collector)`

## Use these instead

A reverse proxy for three URLs, as a layer. Reverse proxies have been spotted in the wild before.

- [hono](https://www.npmjs.com/package/hono): `proxy()` helper and `bodyLimit` middleware for a three-route relay. Fits because: Fetch-standard `Request` / `Response`, runs on Node, Workers, Deno, Bun; the framework behind the Hono recipe (`airlocks/hono.ts`)
- [@fastify/http-proxy](https://www.npmjs.com/package/@fastify/http-proxy): prefix-mounted reverse proxy plugin. Fits because: the framework behind the Fastify recipe (`airlocks/fastify.ts`); header rewriting and body limits are options
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): the browser side that sends to the relay. Fits because: standard OTLP exporter pointed at your own origin

## Recipe: an OTLP relay without a library

better-effect ships no HTTP server (C21, C22), so this is a route in your framework. Hono version:

```ts
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { proxy } from 'hono/proxy';

type Signal = 'traces' | 'logs' | 'metrics';
const signals: readonly Signal[] = ['traces', 'logs', 'metrics'];
const accepted = new Set(['application/json', 'application/x-protobuf']);

export const otlpRelay = (collector: string, headers: Record<string, string>) => {
  const app = new Hono();
  for (const signal of signals) {
    app.post(`/v1/${signal}`, bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c: Context) => {
      const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!accepted.has(type)) return c.body(null, 415);
      try {
        return await proxy(`${collector}/v1/${signal}`, {
          method: 'POST',
          body: await c.req.arrayBuffer(),
          headers: { 'content-type': type, ...headers },
          signal: AbortSignal.timeout(10_000),
        });
      } catch (e) {
        return c.body(null, e instanceof DOMException && e.name === 'TimeoutError' ? 504 : 502);
      }
    });
  }
  return app;
};

// app.route('/otlp', otlpRelay(process.env.OTEL_EXPORTER_OTLP_ENDPOINT!, { authorization: token }));
```

There is no op here on purpose: nothing has typed failures worth declaring, and the handler is a pipe. If the relay needs auth or rate limiting, use the framework middleware (C21 `HttpApiMiddleware`).

## Notes and gaps

- Product area with no G2 building block (same rule as chat, cli, cluster: out-of-scope + recipe + npm picks). Suggested docs placement: a section "Browser telemetry: relay or Collector (upstream `OtlpProxy`)" in "Observability with OpenTelemetry".
- Upstream switches off tracing for the forwarding request so the relay does not create spans about telemetry. With OTel HTTP instrumentation installed, do the same with its ignore hook (C22 `HttpClient.TracerDisabledWhen`: `ignoreRequestHook`).
- Upstream forwards `content-encoding` and asks the collector for an uncompressed response; with `proxy()` add `'accept-encoding': 'identity'` to the outgoing headers if your platform does not decompress transparently.
- The first choice is usually no code: browsers can post straight to an OpenTelemetry Collector that has CORS configured, and the Collector adds credentials when it forwards to the vendor.

---
<!-- file: api/packages/effect/observability/OtlpResource.md -->

# packages/effect/observability/OtlpResource → better-effect

Upstream purpose: Describes "who is sending": builds the OTLP resource (service name, service version, SDK name/language/version, extra attributes), optionally filling gaps from `OTEL_SERVICE_NAME`, `OTEL_SERVICE_VERSION` and `OTEL_RESOURCE_ATTRIBUTES`. Also holds the OTLP wire types for attribute values (string, bool, int, double, array, key/value list, bytes), 64-bit integers, and the converters from arbitrary JavaScript values to them.

Module disposition: standard → `Resource` from `@opentelemetry/resources` (`resourceFromAttributes`, `defaultResource`, env detector) and `Attributes` from `@opentelemetry/api`; the wire encoding is the exporter's business (ST-16, ST-42)

Package fate: see package summary (`observability/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Resource` | interface | `standard` | `Resource` from `@opentelemetry/resources` | Attributes as a plain record, plus `merge` |
| `make` | const | `standard` | `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2', 'deployment.environment.name': 'prod' })` | `telemetry.sdk.*` attributes are added by `defaultResource()`; the SDK merges it in for you |
| `fromConfig` | const | `standard` | `new NodeSDK({ resource: resourceFromAttributes({ [ATTR_SERVICE_VERSION]: pkg.version }) })`; `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are merged in by the SDK's env detector | Upstream also reads `OTEL_SERVICE_VERSION`, which is not a specification variable; the standard spelling is `OTEL_RESOURCE_ATTRIBUTES=service.version=1.4.2` |
| `serviceNameUnsafe` | const | `standard` | `resource.attributes[ATTR_SERVICE_NAME]` | Returns `undefined` when absent instead of throwing; the SDK defaults it to `unknown_service:<process>` |
| `entriesToAttributes` | const | `platform` | `Object.fromEntries(entries)`, typed as `Attributes`; usually just the object literal: `span.setAttributes({ tenant, attempt })` | OTel takes a record, not a key/value array |
| `unknownToAttributeValue` | const | `platform` | `const attr = (v: unknown): AttributeValue => typeof v === 'string' \|\| typeof v === 'number' \|\| typeof v === 'boolean' ? v : typeof v === 'bigint' ? String(v) : JSON.stringify(v) ?? String(v)` | Span and metric attributes are primitives or arrays of primitives; decide once how objects are flattened. Log bodies accept nested values (`AnyValue` from `@opentelemetry/api-logs`) |
| `KeyValue` | interface | `standard` | One property of `Attributes`: `{ tenant: 'acme' }` | Wire shape `{ key, value }` is produced by the exporter |
| `AnyValue` | interface | `standard` | `AttributeValue` from `@opentelemetry/api` (spans, metrics); `AnyValue` from `@opentelemetry/api-logs` (log bodies and log attributes) | The tagged wire form (`stringValue`, `intValue`, …) never appears in application code |
| `ArrayValue` | interface | `standard` | `string[] \| number[] \| boolean[]` inside `AttributeValue`: `span.setAttribute('http.route.params', ['id', 'tab'])` | Homogeneous arrays of primitives |
| `KeyValueList` | interface | `standard` | `AnyValueMap` from `@opentelemetry/api-logs` for log records; for spans use dotted keys: `{ 'user.id': id, 'user.plan': plan }` | Nested maps are a Logs feature; span attributes stay flat |
| `LongBits` | interface | `platform` | `bigint`: `const ns = process.hrtime.bigint()`; halves, if a protocol insists: `Number(n & 0xffff_ffffn)` and `Number(n >> 32n)` | JavaScript has had 64-bit integers since ES2020 |
| `Fixed64` | type | `platform` | `bigint`, or its decimal string in JSON: `String(ns)`; SDK timestamps are `HrTime` (`[seconds, nanoseconds]`) or a `Date` | OTLP/JSON writes 64-bit integers as strings; the exporter does it |

## You already have this

**The platform already does it** (`platform`, 4)

- `OtlpResource.entriesToAttributes` → `Object.fromEntries(entries)`, typed as `Attributes`; usually just the object literal: `span.setAttributes({ tenant, attempt })`
- `OtlpResource.unknownToAttributeValue` → `const attr = (v: unknown): AttributeValue => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : typeof v === 'bigint' ? String(v) : JSON.stringify(v) ?? String(v)`
- `OtlpResource.LongBits` → `bigint`: `const ns = process.hrtime.bigint()`; halves, if a protocol insists: `Number(n & 0xffff_ffffn)` and `Number(n >> 32n)`
- `OtlpResource.Fixed64` → `bigint`, or its decimal string in JSON: `String(ns)`; SDK timestamps are `HrTime` (`[seconds, nanoseconds]`) or a `Date`

**A standard already covers it** (`standard`, 8)

- `OtlpResource.Resource` → `Resource` from `@opentelemetry/resources`
- `OtlpResource.make` → `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2', 'deployment.environment.name': 'prod' })`
- `OtlpResource.fromConfig` → `new NodeSDK({ resource: resourceFromAttributes({ [ATTR_SERVICE_VERSION]: pkg.version }) })`; `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are merged in by the SDK's env detector
- `OtlpResource.serviceNameUnsafe` → `resource.attributes[ATTR_SERVICE_NAME]`
- `OtlpResource.KeyValue` → One property of `Attributes`: `{ tenant: 'acme' }`
- `OtlpResource.AnyValue` → `AttributeValue` from `@opentelemetry/api` (spans, metrics); `AnyValue` from `@opentelemetry/api-logs` (log bodies and log attributes)
- `OtlpResource.ArrayValue` → `string[] | number[] | boolean[]` inside `AttributeValue`: `span.setAttribute('http.route.params', ['id', 'tab'])`
- `OtlpResource.KeyValueList` → `AnyValueMap` from `@opentelemetry/api-logs` for log records; for spans use dotted keys: `{ 'user.id': id, 'user.plan': plan }`

## Use these instead

Twelve exports to say "service.name is a string".

- [@opentelemetry/resources](https://www.npmjs.com/package/@opentelemetry/resources): `resourceFromAttributes`, `defaultResource`, env / host / process detectors. Fits because: a plain value passed to the SDK constructor
- [@opentelemetry/semantic-conventions](https://www.npmjs.com/package/@opentelemetry/semantic-conventions): constants for attribute names (`ATTR_SERVICE_NAME`, `ATTR_SERVICE_VERSION`, …). Fits because: string constants; tree-shakeable, no runtime
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `Attributes` and `AttributeValue` types. Fits because: attributes are plain objects of primitives

## Notes and gaps

- ST-42 Version attribute: G2 gives `@better-effect/opentelemetry` the job of attaching it. The application version belongs on the resource (`service.version`, set once as in `make`); the version of better-effect itself is recorded by `@better-effect/opentelemetry` (C12 `Version`). Where exactly `@better-effect/opentelemetry` puts its own version is part of Q-C24-03.
- Attribute conversion rules upstream, for reference when migrating data: integers in the signed 64-bit range become ints (as a string beyond the safe-integer range), other numbers doubles, bigints outside 64 bits become strings, byte arrays become bytes, plain objects become key/value lists, everything else is formatted to a string. In OTel application code you pass primitives and arrays; anything richer you stringify yourself (row `unknownToAttributeValue`).
- If you do write an exporter and need the wire shapes, they are defined by the OTLP specification (opentelemetry-proto); `@opentelemetry/otlp-transformer` exposes serializers (`JsonTraceSerializer`, `ProtobufTraceSerializer`, and the metrics/logs equivalents) that take SDK objects, so you still do not build them by hand.

---
<!-- file: api/packages/effect/observability/OtlpSerialization.md -->

# packages/effect/observability/OtlpSerialization → better-effect

Upstream purpose: A service with three functions (traces, metrics, logs) that turn an OTLP payload object into an HTTP request body, with two implementations: JSON (`application/json`, with care for non-finite numbers and byte values) and protobuf (`application/x-protobuf`, using a built-in encoder).

Module disposition: standard → the OTLP exporter package you import: `@opentelemetry/exporter-*-otlp-http` (JSON) or `@opentelemetry/exporter-*-otlp-proto` (protobuf); serializers from `@opentelemetry/otlp-transformer` for custom transports

Package fate: see package summary (`observability/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OtlpSerialization` | class | `standard` | `const bytes = JsonTraceSerializer.serializeRequest(spans)` from `@opentelemetry/otlp-transformer` when you own the transport; otherwise nothing: the exporter serializes | A service class becomes an import (C17 rule: service classes → the thing itself, layers → not needed) |
| `layerJson` | const | `standard` | `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'` | Also `exporter-metrics-otlp-http`, `exporter-logs-otlp-http` |
| `layerProtobuf` | const | `standard` | `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'` | Also `exporter-metrics-otlp-proto`, `exporter-logs-otlp-proto` |

## You already have this

**A standard already covers it** (`standard`, 3)

- `OtlpSerialization.OtlpSerialization` → `const bytes = JsonTraceSerializer.serializeRequest(spans)` from `@opentelemetry/otlp-transformer` when you own the transport; otherwise nothing: the exporter serializes
- `OtlpSerialization.layerJson` → `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'`
- `OtlpSerialization.layerProtobuf` → `import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'`

## Use these instead

Dependency injection for the choice between two import paths.

- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): JSON-encoded OTLP over HTTP. Fits because: pick by import; nothing to provide
- [@opentelemetry/exporter-trace-otlp-proto](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-proto): protobuf-encoded OTLP over HTTP. Fits because: same constructor options
- [@opentelemetry/otlp-transformer](https://www.npmjs.com/package/@opentelemetry/otlp-transformer): `JsonTraceSerializer`, `ProtobufTraceSerializer` (and metrics/logs) for hand-rolled transports. Fits because: pure functions from SDK objects to `Uint8Array`

## Notes and gaps

- JSON is easier to debug (readable in a network tab, accepted by every OTLP/HTTP endpoint); protobuf is smaller and cheaper to encode. Either works with gzip.
- For general-purpose binary encoding see C18 ("Data formats: bring a parser"); OTLP needs none of it because the exporters carry their own encoder.

---
<!-- file: api/packages/effect/observability/OtlpTracer.md -->

# packages/effect/observability/OtlpTracer → better-effect

Upstream purpose: Creates a tracer for upstream's tracing system whose spans, when they end and are sampled, are converted to OTLP spans (ids, parent, kind, timestamps, attributes, events, links, status from the exit value) and pushed to the batch exporter. Supports a ratio sampler (optionally parent-based, decided from the trace id), a hook to run code with the span installed in a foreign context, and configuration from `OTEL_*` variables including `OTEL_TRACES_SAMPLER`.

Module disposition: standard → the OpenTelemetry trace SDK: `BatchSpanProcessor` + `OTLPTraceExporter` + a `Sampler`; spans are created by `traced('name', op)` from `@better-effect/opentelemetry` or directly with `@opentelemetry/api` (CC-07, ST-16, ST-17; C12 `Tracer`)

Package fate: see package summary (`observability/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `standard` | `const processor = new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }), { maxExportBatchSize: 1000, scheduledDelayMillis: 5000 })`; spans: `traced('charge', charge(order))` | A backend is a span processor / exporter, not a tracer (C12 `Tracer.make`) |
| `layer` | const | `standard` | `new NodeSDK({ spanProcessors: [processor], sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) }).start()` | `sampler: { ratio, parentBased }` upstream; leave `sampler` out to keep every trace |
| `layerFromConfig` | const | `standard` | `new NodeSDK().start()` with `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1`; batch tuning via `OTEL_BSP_*` | Standard variables, read by the SDK |
| `TraceData` | interface | `standard` | `ReadableSpan[]` from `@opentelemetry/sdk-trace`, as handed to `SpanExporter.export(spans, done)`; in tests `new InMemorySpanExporter().getFinishedSpans()` | The OTLP envelope is built by the exporter |
| `ResourceSpan` | interface | `standard` | `span.resource` on each `ReadableSpan` | Grouping by resource happens at serialization |
| `ScopeSpan` | interface | `open` | Q-C24-03. Today, with the API directly: `span.instrumentationScope` is whatever you passed to `trace.getTracer('billing', '1.4.2')` | Upstream reports one fixed scope (the library's name and version) for every span. Which scope do spans from `traced(name, op)` report: (a) a fixed `@better-effect/opentelemetry` scope with the better-effect version (this would also be where ST-42 lands); (b) a caller-supplied tracer, e.g. `traced(name, op, { tracer })` or `tracedWith(trace.getTracer('billing'))`, so backends can filter by application module; (c) fixed by default, overridable? Related: Q-C12-02 (span options on `traced`) R6: becomes `package` once ⚑ D-42 (recommended, not decided) is confirmed. |

## You already have this

**A standard already covers it** (`standard`, 5)

- `OtlpTracer.make` → `const processor = new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }), { maxExportBatchSize: 1000, scheduledDelayMillis: 5000 })`; spans: `traced('charge', charge(order))`
- `OtlpTracer.layer` → `new NodeSDK({ spanProcessors: [processor], sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) }).start()`
- `OtlpTracer.layerFromConfig` → `new NodeSDK().start()` with `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1`; batch tuning via `OTEL_BSP_*`
- `OtlpTracer.TraceData` → `ReadableSpan[]` from `@opentelemetry/sdk-trace`, as handed to `SpanExporter.export(spans, done)`; in tests `new InMemorySpanExporter().getFinishedSpans()`
- `OtlpTracer.ResourceSpan` → `span.resource` on each `ReadableSpan`

**Still open; what you write today** (`open`, 1)

- `OtlpTracer.ScopeSpan` → Q-C24-03. Today, with the API directly: `span.instrumentationScope` is whatever you passed to `trace.getTracer('billing', '1.4.2')`

## Use these instead

A tracer that exports to OpenTelemetry without being an OpenTelemetry tracer. The spans arrive either way.

- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): span processors, samplers, `ReadableSpan`, in-memory exporter for tests. Fits because: the piece `@better-effect/opentelemetry` spans flow into once registered
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): OTLP/HTTP span exporter. Fits because: one options object
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): registers provider, context manager and W3C propagator in one call. Fits because: `trace.getActiveSpan()` then works inside ops with no extra wiring

## Notes and gaps

- Span content mapping, for dashboards that survive the migration: span kind, attributes, events and links map one-to-one (C12 `Tracer`). Status: upstream derives it from the exit value (success → OK, interruption → OK with an interruption attribute, failure → ERROR with an exception event). For `traced` the natural equivalents are `settle`-style outcomes: `ok` → unset/OK, `failure` → ERROR with `error.type` = the `name`, `defect` → ERROR with `recordException`, `aborted` → a cancellation attribute. G2 (runtime view) already states that attempt number and error tag are recorded as attributes; the exact attribute names are not written down anywhere yet and belong with Q-C12-02.
- Sampling: upstream's ratio sampler keeps a trace when the low bits of its id clear a threshold, so all spans of a trace share the decision; `TraceIdRatioBasedSampler` gives the same guarantee, and `ParentBasedSampler` is the `parentBased: true` default.
- The `context` hook (make the current span visible to foreign code) is the SDK's context manager; `NodeSDK` installs an `AsyncLocalStorage`-based one. G3 BP-01 tracks TC39 AsyncContext for runtimes without it.
- Outgoing and incoming trace headers are handled by the OTel propagation API (C22), not by the tracer backend.
- Open (`ScopeSpan`): Upstream reports one fixed scope (the library's name and version) for every span. Which scope do spans from `traced(name, op)` report: (a) a fixed `@better-effect/opentelemetry` scope with the better-effect version (this would also be where ST-42 lands); (b) a caller-supplied tracer, e.g. `traced(name, op, { tracer })` or `tracedWith(trace.getTracer('billing'))`, so backends can filter by application module; (c) fixed by default, overridable? Related: Q-C12-02 (span options on `traced`) R6: becomes `package` once ⚑ D-42 (recommended, not decided) is confirmed.

---
<!-- file: api/packages/effect/observability/PrometheusMetrics.md -->

# packages/effect/observability/PrometheusMetrics → better-effect

Upstream purpose: Renders a snapshot of upstream's metric registry in the Prometheus text exposition format: name sanitising and optional prefix or custom name mapping, `# HELP` / `# TYPE` lines, labels from attributes, cumulative `_bucket` / `_sum` / `_count` series for histograms, quantile series for summaries, one series per value for frequency tables. A layer adds a `GET /metrics` route to the HTTP router.

Module disposition: standard → the Prometheus exposition format via `PrometheusExporter` from `@opentelemetry/exporter-prometheus` (an OTel metric reader with a scrape endpoint), or `@prometheus-io/client` when the service is Prometheus-native (CC-07; C10 `Metric`)

Package fate: see package summary (`observability/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MetricNameMapper` | type | `standard` | An SDK view: `new NodeSDK({ views: [{ instrumentName: 'http.duration', name: 'http_request_duration' }] })`; with `@prometheus-io/client` the name is the one you typed | Dots and other illegal characters are sanitised to `_` by the exporter, as upstream does |
| `FormatOptions` | interface | `standard` | `new PrometheusExporter({ prefix: 'billing' })`, or `new PrometheusSerializer('billing')` | Prefix is an option; renaming is a view (previous row) |
| `HttpOptions` | interface | `standard` | `new PrometheusExporter({ port: 9464, endpoint: '/metrics', prefix: 'billing' })` | Path, port, host and prefix in one config object |
| `format` | const | `standard` | `const text = new PrometheusSerializer().serialize((await reader.collect()).resourceMetrics)`; with `@prometheus-io/client`: `const text = await register.metrics()` | `reader` is any SDK `MetricReader` |
| `formatUnsafe` | const | `standard` | The same expression; collection is asynchronous in the SDK, so there is no synchronous variant: `await` it | Observable instruments may run async callbacks during collection |
| `layerHttp` | const | `standard` | `new NodeSDK({ metricReaders: [new PrometheusExporter({ port: 9464 })] }).start()` (own listener on `:9464/metrics`); on your own router with `@prometheus-io/client`: `app.get('/metrics', async (c) => c.text(await register.metrics(), 200, { 'content-type': register.contentType }))` | To serve from an existing `node:http` server with the OTel exporter: `new PrometheusExporter({ preventServerStart: true })` and `exporter.getMetricsRequestHandler(req, res)` |

## You already have this

**A standard already covers it** (`standard`, 6)

- `PrometheusMetrics.MetricNameMapper` → An SDK view: `new NodeSDK({ views: [{ instrumentName: 'http.duration', name: 'http_request_duration' }] })`; with `@prometheus-io/client` the name is the one you typed
- `PrometheusMetrics.FormatOptions` → `new PrometheusExporter({ prefix: 'billing' })`, or `new PrometheusSerializer('billing')`
- `PrometheusMetrics.HttpOptions` → `new PrometheusExporter({ port: 9464, endpoint: '/metrics', prefix: 'billing' })`
- `PrometheusMetrics.format` → `const text = new PrometheusSerializer().serialize((await reader.collect()).resourceMetrics)`; with `@prometheus-io/client`: `const text = await register.metrics()`
- `PrometheusMetrics.formatUnsafe` → The same expression; collection is asynchronous in the SDK, so there is no synchronous variant: `await` it
- `PrometheusMetrics.layerHttp` → `new NodeSDK({ metricReaders: [new PrometheusExporter({ port: 9464 })] }).start()` (own listener on `:9464/metrics`); on your own router with `@prometheus-io/client`: `app.get('/metrics', async (c) => c.text(await register.metrics(), 200, { 'content-type': register.contentType }))`

## Use these instead

A Prometheus formatter for metrics that were not in Prometheus format because they were not in OpenTelemetry format either.

- [@opentelemetry/exporter-prometheus](https://www.npmjs.com/package/@opentelemetry/exporter-prometheus): scrape endpoint and text serializer over OTel instruments. Fits because: the same `meter.createCounter` calls serve push (OTLP) and pull (Prometheus)
- [@prometheus-io/client](https://www.npmjs.com/package/@prometheus-io/client): Prometheus-native registry, default Node process metrics, real summaries. Fits because: plain objects you can put in deps; `await register.metrics()` is the whole export API
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): views for renaming instruments and choosing buckets. Fits because: configuration at the composition root, not in op code

## Notes and gaps

- Scraping on a separate port (the exporter default, 9464) keeps `/metrics` off the public listener, which is usually what operations want anyway.
- Summaries: upstream emits quantile series from its summary metric. The OTel API has no summary instrument (C10 `Metric.summary`); use a histogram and let the backend compute quantiles, or `@prometheus-io/client` `Summary` if client-side quantiles are a requirement.
- Frequency tables come out upstream as a counter with one label per observed value; that is exactly a counter with an attribute (`seen.add(1, { kind })`).
- Serverless and Workers cannot be scraped; push OTLP there (`observability/OtlpMetrics`, Q-C24-02).

---
<!-- file: api/packages/effect/observability/index.md -->

# packages/effect/observability/index → better-effect

Upstream purpose: Barrel of upstream's built-in telemetry export (`effect/unstable/observability`): a home-grown OTLP/HTTP exporter for the library's own logs, metrics and spans (JSON or protobuf, batching, retry, env-var configuration), an OTLP relay route for browser telemetry, and a Prometheus text formatter with a `/metrics` route. None of it uses the OpenTelemetry SDK; it re-implements the export half of it for upstream's private tracer, logger and metric registry.

Module disposition: standard → the OpenTelemetry SDK and its OTLP / Prometheus exporters, registered once at the composition root; op code keeps calling `@opentelemetry/api` and `traced(name, op)` from `@better-effect/opentelemetry` (CC-07, ST-16, ST-17)

Package fate: not needed as a package: there is no `@better-effect/otlp` and `@better-effect/opentelemetry` stays what G2 says it is (`traced`, automatic span names, ST-42 Version attribute). Upstream needs its own exporter because its tracer, logger and metric registry are private formats; better-effect emits through `@opentelemetry/api` (C10 `Metric`, C12 `Tracer`, `Logger`), so the stock SDK exports it. The OTLP relay is an out-of-scope recipe (framework route or the OpenTelemetry Collector). Three things are open: who flushes telemetry at exit (Q-C24-01), the recommended setup on fetch-only runtimes (Q-C24-02), and the instrumentation scope `traced` reports (Q-C24-03)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Otlp` | namespace-re-export | `standard` | `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node` | See `observability/Otlp` |
| `OtlpExporter` | namespace-re-export | `standard` | `new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }))` | See `observability/OtlpExporter`; flushing is Q-C24-01 |
| `OtlpLogger` | namespace-re-export | `standard` | `new BatchLogRecordProcessor(new OTLPLogExporter({ url }))`; emit with `logs.getLogger('billing').emit({ severityNumber, body })` | See `observability/OtlpLogger` |
| `OtlpMetrics` | namespace-re-export | `standard` | `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url }), exportIntervalMillis: 10_000 })` | See `observability/OtlpMetrics` |
| `OtlpProxy` | namespace-re-export | `out-of-scope` | `app.post('/otlp/v1/:signal', (c) => proxy(collector + '/v1/' + c.req.param('signal'), { raw: c.req.raw, headers }))` with `hono/proxy`, or the Collector's own OTLP receiver | See `observability/OtlpProxy` |
| `OtlpResource` | namespace-re-export | `standard` | `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2' })` | See `observability/OtlpResource` |
| `OtlpSerialization` | namespace-re-export | `standard` | The import path picks the encoding: `@opentelemetry/exporter-trace-otlp-http` (JSON) or `-proto` (protobuf) | See `observability/OtlpSerialization` |
| `OtlpTracer` | namespace-re-export | `standard` | `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))], sampler })`; spans come from `traced('charge', op)` | See `observability/OtlpTracer` |
| `PrometheusMetrics` | namespace-re-export | `standard` | `new PrometheusExporter({ port: 9464 })` in `metricReaders`, or `await register.metrics()` with `@prometheus-io/client` | See `observability/PrometheusMetrics` |

## You already have this

**A standard already covers it** (`standard`, 8)

- `observability.Otlp` → `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`
- `observability.OtlpExporter` → `new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }))`
- `observability.OtlpLogger` → `new BatchLogRecordProcessor(new OTLPLogExporter({ url }))`; emit with `logs.getLogger('billing').emit({ severityNumber, body })`
- `observability.OtlpMetrics` → `new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url }), exportIntervalMillis: 10_000 })`
- `observability.OtlpResource` → `resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2' })`
- `observability.OtlpSerialization` → The import path picks the encoding: `@opentelemetry/exporter-trace-otlp-http` (JSON) or `-proto` (protobuf)
- `observability.OtlpTracer` → `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))], sampler })`; spans come from `traced('charge', op)`
- `observability.PrometheusMetrics` → `new PrometheusExporter({ port: 9464 })` in `metricReaders`, or `await register.metrics()` with `@prometheus-io/client`

**Not our product area; write this instead** (`out-of-scope`, 1)

- `observability.OtlpProxy` → `app.post('/otlp/v1/:signal', (c) => proxy(collector + '/v1/' + c.req.param('signal'), { raw: c.req.raw, headers }))` with `hono/proxy`, or the Collector's own OTLP receiver

## Use these instead

An OpenTelemetry exporter that avoids depending on OpenTelemetry. Nine modules of independence.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): the API your ops and libraries call (spans, meters, propagation). Fits because: the contract `@better-effect/opentelemetry` targets; a no-op until an SDK is registered, so nothing is locked in
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node): one object that wires resource, span processors, metric readers, log processors and `OTEL_*` variables. Fits because: configured once at the composition root, outside op code; `await sdk.shutdown()` is a plain promise
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http): OTLP/HTTP span exporter (siblings exist for metrics, logs and protobuf). Fits because: talks to any OTLP backend or the Collector; swapping vendors is a URL change
- [@opentelemetry/exporter-prometheus](https://www.npmjs.com/package/@opentelemetry/exporter-prometheus): Prometheus scrape endpoint as an OTel metric reader. Fits because: same instruments, pull instead of push

## Notes and gaps

- This barrel is the answer to "how does telemetry leave the process". In better-effect the question has no library-specific answer: ops emit through `@opentelemetry/api` (C10 `Metric` → standard, C12 `Tracer` → standard, `LogLevel` → `SeverityNumber`, `Logger` → the app logger in deps or OTel Logs), and whichever OpenTelemetry SDK the application registers exports it. `@better-effect/opentelemetry` only adds `traced(name, op)`.
- Composition-root sketch (the whole of upstream's `Otlp.layer`, in SDK terms):

  ```ts
  import { NodeSDK } from '@opentelemetry/sdk-node';
  import { resourceFromAttributes } from '@opentelemetry/resources';
  import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
  import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
  import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
  import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
  import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
  import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';

  const base = 'https://otel.example.com';
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({ 'service.name': 'billing', 'service.version': '1.4.2' }),
    spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: `${base}/v1/traces` }))],
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }) })],
    logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: `${base}/v1/logs` }))],
  });
  sdk.start();
  // ... run the app ...
  await sdk.shutdown();
  ```
- Target docs page: "Observability with OpenTelemetry" gets a section "Exporting: OTLP and Prometheus (upstream `effect/unstable/observability`)" that shows the upstream layer next to this setup, as a platform-note. Nothing is dropped from the docs.
- Related open questions already recorded: Q-C09-06 (no ambient logger, being confirmed), Q-C10-01 (automatic per-op metrics), Q-C12-02 (span options on `traced`), and trace-header handling in C22 (OTel propagation API).
- New open questions from this batch: Q-C24-01 (`OtlpExporter.Flusher`), Q-C24-02 (`Otlp.layerJson`), Q-C24-03 (`OtlpTracer.ScopeSpan`).
