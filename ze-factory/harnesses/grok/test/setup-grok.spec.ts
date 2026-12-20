import { describe, expect, it } from '@rstest/core';
import {
  hasGrokBlock,
  hasTelemetryTable,
  withGrokBlock,
  withoutGrokBlock,
} from '../src/otel/setup-grok.ts';

const CONFIG = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';

describe('setup-grok: unit tests generated from this BDD description: Given the text of a Grok config file, When the block that turns on the external OTEL stream is added or removed, Then a new file gets the whole block (SGK-01), the block goes in front of the first table and the rest stays as it was (SGK-02), a second call gives the same text (SGK-03), a file with its own telemetry table gets no block (SGK-04), the telemetry check ignores our block and names that only look alike (SGK-05), and removing the block from a file without one changes nothing (SGK-06)', () => {
  it('[SGK-01] a new file gets the block with the exporters, the endpoint and the protocol (valid)', () => {
    const text = withGrokBlock('') ?? '';
    expect(hasGrokBlock(text)).toBe(true);
    expect(text).toBe(
      [
        '# >>> better-effect otel grok (tools/scripts/setup-otel.sh)',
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
});
