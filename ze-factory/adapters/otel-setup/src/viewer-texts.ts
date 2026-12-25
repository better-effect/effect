export const JAEGER_VERSION = '2.23.0';
export const VIEWER_LABEL = 'dev.better-effect.jaeger';
export const VIEWER_UNIT = 'better-effect-jaeger.service';
export const VIEWER_OTLP_PORT = 14_317;
export const VIEWER_UI_PORT = 16_686;
export const VIEWER_QUERY_PORT = 16_685;
export const VIEWER_OTLP = `127.0.0.1:${String(VIEWER_OTLP_PORT)}`;
export const VIEWER_UI = `http://127.0.0.1:${String(VIEWER_UI_PORT)}`;
export const VIEWER_MAX_TRACES = 5000;
export const JAEGER_RELEASES = 'https://github.com/jaegertracing/jaeger/releases/download';

export const JAEGER_SHA256: Readonly<Record<string, string>> = Object.freeze({
  darwin_arm64: 'ed4f00636e5a909cf8ce3fcdaf26a1ea7977163fe29da8fb5031b37a6a9682c4',
  darwin_amd64: 'adbb03574cb3cd426cde05f610a59f1b0583ac15ec5ce0448686f005e556d236',
  linux_arm64: 'cae0446021462a6da5e1dc2663d047450cb5974e4e398886d2adcaca05d26ab7',
  linux_amd64: '4b7bd152ed31d2205e4e73b873d289c61cd3fabaecc86443070143448d40b753',
});

export function viewerConfig(): string {
  return `# Written by setup-otel (pnpm setup-otel --viewer). Loopback only. Traces stay in memory.
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: ${VIEWER_OTLP}
exporters:
  jaeger_storage_exporter:
    trace_storage: director
extensions:
  jaeger_storage:
    backends:
      director:
        memory:
          max_traces: ${String(VIEWER_MAX_TRACES)}
  jaeger_query:
    storage:
      traces: director
    enable_tracing: false
    http:
      endpoint: 127.0.0.1:${String(VIEWER_UI_PORT)}
    grpc:
      endpoint: 127.0.0.1:${String(VIEWER_QUERY_PORT)}
service:
  extensions: [jaeger_storage, jaeger_query]
  telemetry:
    logs:
      level: warn
    metrics:
      level: none
  pipelines:
    traces: { receivers: [otlp], exporters: [jaeger_storage_exporter] }`;
}
