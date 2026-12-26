import { describe, expect, it } from '@rstest/core';
import { DEFAULT_GAUGES, DEFAULT_OTEL, tracesURLOf } from '../src/otel-config.ts';

describe('the telemetry settings: unit tests generated from this BDD description: Given the defaults of the telemetry, When nothing is set, Then the live spans are off and the gauges are on; Given an address of a collector, When its traces address is made, Then only plain http to a loopback address passes', () => {
  it('[OCFG-01] the spans are off by default, the collector is this machine, and the gauges are on (valid)', () => {
    expect(DEFAULT_OTEL.enabled).toBe(false);
    expect(tracesURLOf(DEFAULT_OTEL.endpoint)).toBe('http://127.0.0.1:4318/v1/traces');
    expect(DEFAULT_GAUGES).toStrictEqual({ everySeconds: 15 });
  });

  it('[OCFG-02] another machine, a name, https and a login are refused (invalid)', () => {
    const wrong = [
      'http://collector.example:4318',
      'http://localhost:4318',
      'http://10.0.0.1:4318',
      'https://127.0.0.1:4318',
      'http://user:word@127.0.0.1:4318',
      'http://127.0.0.1@collector.example',
    ];
    expect(wrong.map((each) => tracesURLOf(each))).toStrictEqual(wrong.map(() => undefined));
  });

  it('[OCFG-03] a text that is no address gives nothing and does not throw (exceptional)', () => {
    expect(['', 'no address', 'http://'].map((each) => tracesURLOf(each))).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
