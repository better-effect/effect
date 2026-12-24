import { describe, expect, it } from '@rstest/core';
import {
  hasGrokBlock,
  hasTelemetryTable,
  withGrokBlock,
  withoutGrokBlock,
} from '../src/otel/setup-grok.ts';

const CONFIG = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OLD_BLOCK = [
  '# >>> better-effect otel grok (tools/scripts/setup-otel.sh)',
  'telemetry.otel_enabled = true',
  'telemetry.otel_metrics_exporter = "otlp"',
  'telemetry.otel_logs_exporter = "otlp"',
  'telemetry.otel_endpoint = "http://127.0.0.1:4318"',
  'telemetry.otel_protocol = "http/protobuf"',
  '# <<< better-effect otel grok',
].join('\n');
const OLD_CONFIG = `${OLD_BLOCK}\n\n${CONFIG}`;

function blockCount(text: string): number {
  return text.split('\n').filter((line) => line.startsWith('# >>> better-effect otel grok')).length;
}

describe('setup-grok: unit tests generated from this BDD description: Given the text of a Grok config file, When the block that turns on the external OTEL stream is added or removed, Then a new file gets the whole block (SGK-01), the block goes in front of the first table and the rest stays as it was (SGK-02), a second call gives the same text (SGK-03), a file with its own telemetry table gets no block (SGK-04), the telemetry check ignores our block and names that only look alike (SGK-05), removing the block from a file without one changes nothing (SGK-06), and a block with the marker of the old shell script is found, replaced by exactly one block with the marker of the new command and removed (SGK-07)', () => {
  it('[SGK-01] a new file gets the block with the exporters, the endpoint and the protocol (valid)', () => {
    const text = withGrokBlock('') ?? '';
    expect(hasGrokBlock(text)).toBe(true);
    expect(text).toBe(
      [
        '# >>> better-effect otel grok (pnpm setup-otel)',
        'telemetry.otel_enabled = true',
        'telemetry.otel_metrics_exporter = "otlp"',
        'telemetry.otel_logs_exporter = "otlp"',
        'telemetry.otel_endpoint = "http://127.0.0.1:4318"',
        'telemetry.otel_protocol = "http/protobuf"',
        '# <<< better-effect otel grok',
      ].join('\n'),
    );
  });

  it('[SGK-02] the block goes in front of the first table and the rest stays as it was (valid)', () => {
    const text = withGrokBlock(CONFIG) ?? '';
    expect(text.indexOf('telemetry.otel_enabled')).toBeLessThan(text.indexOf('[ui]'));
    expect(text.indexOf('telemetry.otel_enabled')).toBeLessThan(text.indexOf('model ='));
    expect(withoutGrokBlock(text).trim()).toBe(CONFIG.trim());
  });

  it('[SGK-03] a second call gives the same text (valid)', () => {
    const once = withGrokBlock(CONFIG);
    expect(withGrokBlock(once ?? '')).toBe(once);
  });

  it('[SGK-04] a file with its own telemetry table gets no block (invalid)', () => {
    expect(withGrokBlock('[telemetry]\ntrace_upload = false\n')).toBeUndefined();
    expect(withGrokBlock('[telemetry.extra]\na = 1\n')).toBeUndefined();
    expect(withGrokBlock('telemetry.trace_upload = false\n')).toBeUndefined();
  });

  it('[SGK-05] the telemetry check ignores our block and names that are only alike (valid, invalid)', () => {
    expect(hasTelemetryTable(withGrokBlock(CONFIG) ?? '')).toBe(false);
    expect(hasTelemetryTable('[telemetry_other]\na = 1\n')).toBe(false);
    expect(hasTelemetryTable('[telemetry]\n')).toBe(true);
  });

  it('[SGK-06] removing the block from a file without one changes nothing (exceptional)', () => {
    expect(withoutGrokBlock(CONFIG).trim()).toBe(CONFIG.trim());
    expect(hasGrokBlock(CONFIG)).toBe(false);
  });

  it('[SGK-07] a block with the marker of the old shell script is found, replaced by one block with the new marker and removed (valid)', () => {
    expect(hasGrokBlock(OLD_CONFIG)).toBe(true);
    expect(hasTelemetryTable(OLD_CONFIG)).toBe(false);
    const replaced = withGrokBlock(OLD_CONFIG) ?? '';
    expect(blockCount(replaced)).toBe(1);
    expect(replaced).toContain('# >>> better-effect otel grok (pnpm setup-otel)');
    expect(replaced).not.toContain('tools/scripts');
    expect(replaced).toContain('[ui]');
    expect(withGrokBlock(replaced)).toBe(replaced);
    const removed = withoutGrokBlock(OLD_CONFIG);
    expect(removed).not.toContain('better-effect otel grok');
    expect(removed.trim()).toBe(CONFIG.trim());
  });
});
