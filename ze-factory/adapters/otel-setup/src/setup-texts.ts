export const OTELCOL_VERSION = '0.167.0';
export const LABEL = 'dev.better-effect.otelcol';
export const SYSTEMD_UNIT = 'better-effect-otelcol.service';
export const GRPC = '127.0.0.1:4317';
export const HTTP = '127.0.0.1:4318';
export const DEFAULT_MIN_SPAN_NANOS = '100000000';
export const COLLECTOR_LOG_LIMIT_BYTES = 10_485_760;
export const RELEASES =
  'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download';

export const OTELCOL_SHA256: Readonly<Record<string, string>> = Object.freeze({
  darwin_arm64: '0b4da1f3a069c99d4c065ddead9247c8a10a85c10879b439231ff4057db1b798',
  darwin_amd64: '9178fbdcd8ea5a1cad80bb5bfa9d5c979304967e5a76444bb540e439a562e788',
  linux_arm64: '2d5c09d39b8bfb3d5d86c6d5646388ffbd59c08262129e1efa0e24a969ee14ad',
  linux_amd64: 'd18d46290e760f6bdd3bed1a5d867e3431609532f429976d70082f37418872b8',
});

export const SETUP_USAGE = `setup-otel: one local OpenTelemetry Collector per machine, and every agent harness sends to it.

  pnpm setup-otel             install or update (idempotent)
  pnpm setup-otel --check     check only, change nothing
  pnpm setup-otel --uninstall remove the service, the binary and the harness settings
  --skip=<harness>            leave the config of that harness as it is (not with --uninstall)

Nothing leaves the machine: the collector listens on 127.0.0.1 only and writes JSON lines
to ~/.better-effect/otel/. The tool never prints, stores or passes a token.`;

export function collectorConfig(base: string, minSpanNanos: string): string {
  return `# Written by setup-otel (pnpm setup-otel). Loopback only. Nothing leaves this machine.
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: ${GRPC}
      http:
        endpoint: ${HTTP}
processors:
  filter/short-spans:
    error_mode: ignore
    traces:
      span:
        - (end_time_unix_nano - start_time_unix_nano) < ${minSpanNanos} and status.code != STATUS_CODE_ERROR
exporters:
  file/logs:
    path: ${base}/logs.jsonl
    flush_interval: 1s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 20 }
  file/metrics:
    path: ${base}/metrics.jsonl
    flush_interval: 5s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 10 }
  file/traces:
    path: ${base}/traces.jsonl
    flush_interval: 1s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 30 }
service:
  telemetry:
    logs:
      level: warn
    metrics:
      level: none
  pipelines:
    logs: { receivers: [otlp], exporters: [file/logs] }
    metrics: { receivers: [otlp], exporters: [file/metrics] }
    traces: { receivers: [otlp], processors: [filter/short-spans], exporters: [file/traces] }`;
}

export function launchdPlist(bin: string, conf: string, base: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${bin}</string><string>--config</string><string>${conf}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${base}/collector.log</string>
  <key>StandardErrorPath</key><string>${base}/collector.log</string>
</dict>
</plist>`;
}

export function systemdUnit(bin: string, conf: string, base: string): string {
  return `[Unit]
Description=better-effect local OpenTelemetry Collector (loopback only)
[Service]
ExecStart=${bin} --config ${conf}
Restart=always
StandardOutput=append:${base}/collector.log
StandardError=append:${base}/collector.log
[Install]
WantedBy=default.target`;
}

export function selfTestBody(id: string, nanos: string): string {
  return JSON.stringify({
    resourceLogs: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'setup-otel' } }],
        },
        scopeLogs: [{ logRecords: [{ timeUnixNano: nanos, body: { stringValue: id } }] }],
      },
    ],
  });
}
