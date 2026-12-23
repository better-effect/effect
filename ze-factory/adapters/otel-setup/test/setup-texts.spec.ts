import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MIN_SPAN_NANOS, collectorConfig } from '../src/setup-texts.ts';

function rotationOf(text: string, exporter: string): string | undefined {
  const lines = text.split('\n');
  const start = lines.indexOf(`  file/${exporter}:`);
  return lines.slice(start + 1, start + 6).find((line) => line.trim().startsWith('rotation:'));
}

describe('collector config text: unit tests generated from this BDD description: Given the collector config that setup-otel writes for a base folder, When the text is made, Then the traces keep 30 backups of 100 MB and seven days (SPR-04), the logs and metrics keep their own backups (SPR-05), the text says nothing of 20 GB and the base folder is in each path (SPR-06)', () => {
  const text = collectorConfig('/home/octo/.better-effect/otel', DEFAULT_MIN_SPAN_NANOS);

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
});
