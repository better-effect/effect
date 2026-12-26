import { describe, expect, it } from '@rstest/core';
import {
  COLLECTOR_LOG_LIMIT_BYTES,
  DEFAULT_MIN_SPAN_NANOS,
  DIRECTOR_SERVICE,
  collectorConfig,
  launchdPlist,
  systemdUnit,
} from '../src/setup-texts.ts';
import { viewerConfig } from '../src/viewer-texts.ts';

function rotationOf(text: string, exporter: string): string | undefined {
  const lines = text.split('\n');
  const start = lines.indexOf(`  file/${exporter}:`);
  return lines.slice(start + 1, start + 6).find((line) => line.trim().startsWith('rotation:'));
}

describe('collector config text: unit tests generated from this BDD description: Given the collector config that setup-otel writes for a base folder, When the text is made, Then the traces keep 30 backups of 100 MB and seven days (SPR-04), the logs and metrics keep their own backups (SPR-05), the text says nothing of 20 GB and the base folder is in each path (SPR-06), the collector logs only warnings so its own log grows slowly (SPR-07), the size cap of collector.log is 10 MB (SPR-08), and both service files write to the one collector.log under the base folder (SPR-09), the traces of the director take a pipeline of their own with no filter and with a file that no reader of the harness traces scans, and every other trace keeps the filter and its file (SPR-17), the viewer exporter is there only with a viewer and changes no other line (SPR-18), and each address of the collector and of the viewer is a loopback address (SPR-19)', () => {
  const text = collectorConfig('/home/octo/.better-effect/otel', DEFAULT_MIN_SPAN_NANOS, false);
  const withViewer = collectorConfig(
    '/home/octo/.better-effect/otel',
    DEFAULT_MIN_SPAN_NANOS,
    true,
  );

  it('[SPR-04] the traces exporter keeps 30 backups of 100 MB for 7 days (valid)', () => {
    expect(rotationOf(text, 'traces')).toContain(
      'max_megabytes: 100, max_days: 7, max_backups: 30',
    );
  });

  it('[SPR-05] the logs and the metrics exporters keep 20 and 10 backups (valid)', () => {
    expect(rotationOf(text, 'logs')).toContain('max_backups: 20');
    expect(rotationOf(text, 'metrics')).toContain('max_backups: 10');
  });

  it('[SPR-06] the text has no 20 GB line, no old 200 backups, and each file path is under the base folder (invalid)', () => {
    expect(text).not.toContain('20 GB');
    expect(text).not.toContain('max_backups: 200');
    for (const name of ['logs', 'metrics', 'traces']) {
      expect(text).toContain(`path: /home/octo/.better-effect/otel/${name}.jsonl`);
    }
  });

  it('[SPR-07] the collector logs at warn level, and the text still turns the metrics off (valid)', () => {
    expect(text).toContain('    logs:\n      level: warn\n    metrics:\n      level: none');
    expect(text).not.toContain('level: debug');
  });

  it('[SPR-08] the cap of collector.log is 10 MB and is a positive whole number of bytes (valid, exceptional)', () => {
    expect(COLLECTOR_LOG_LIMIT_BYTES).toBe(10 * 1024 * 1024);
    expect(Number.isInteger(COLLECTOR_LOG_LIMIT_BYTES)).toBe(true);
  });

  it('[SPR-09] the launchd file and the systemd unit name the same collector.log of the base folder (valid)', () => {
    const service = {
      about: 'a daemon',
      label: 'dev.example',
      bin: '/b/bin',
      conf: '/b/config.yaml',
      log: '/b/collector.log',
    };
    const plist = launchdPlist(service);
    const unit = systemdUnit(service);
    expect(plist).toContain('<key>Label</key><string>dev.example</string>');
    expect(unit).toContain('Description=a daemon');
    expect(plist).toContain('<key>StandardOutPath</key><string>/b/collector.log</string>');
    expect(plist).toContain('<key>StandardErrorPath</key><string>/b/collector.log</string>');
    expect(unit).toContain('StandardOutput=append:/b/collector.log');
    expect(unit).toContain('StandardError=append:/b/collector.log');
  });

  it('[SPR-17] the director has its own pipeline with no filter, and the other traces keep theirs (valid)', () => {
    expect(text).toContain(`condition: attributes["service.name"] == "${DIRECTOR_SERVICE}"`);
    expect(text).toContain('default_pipelines: [traces]');
    expect(text).toContain(
      'traces/director: { receivers: [routing/director], exporters: [file/director-traces] }',
    );
    expect(text).toContain(
      'traces: { receivers: [routing/director], processors: [filter/short-spans], exporters: [file/traces] }',
    );
    expect(text).toContain('path: /home/octo/.better-effect/otel/director-traces.jsonl');
    expect('director-traces.jsonl').not.toMatch(/^traces.*\.jsonl$/u);
  });

  it('[SPR-18] only a viewer adds the exporter, with no retry (valid, invalid)', () => {
    expect(text).not.toContain('viewer');
    expect(withViewer).toContain('exporters: [file/director-traces, otlp_grpc/viewer]');
    expect(withViewer).toContain('retry_on_failure: { enabled: false }');
    const lines = withViewer.split('\n');
    const missing = text.split('\n').filter((line) => !lines.includes(line));
    expect(missing).toStrictEqual([
      '    traces/director: { receivers: [routing/director], exporters: [file/director-traces] }',
    ]);
  });

  it('[SPR-19] each address is a loopback address, and the viewer keeps a limited count of traces (exceptional)', () => {
    const addresses = [withViewer, viewerConfig()].flatMap((config) =>
      [...config.matchAll(/endpoint: (?<address>\S+)/gu)].map((match) => match.groups?.['address']),
    );
    expect(addresses).toStrictEqual([
      '127.0.0.1:4317',
      '127.0.0.1:4318',
      '127.0.0.1:14317',
      '127.0.0.1:14317',
      '127.0.0.1:16686',
      '127.0.0.1:16685',
    ]);
    expect(viewerConfig()).toContain('max_traces: 5000');
  });
});
