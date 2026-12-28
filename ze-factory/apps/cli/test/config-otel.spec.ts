import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_GAUGES, DEFAULT_OTEL } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function decoded(patch: Record<string, unknown>, key: 'otel' | 'gauges'): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value[key] : found.error.message;
}

describe('config keys otel and gauges: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key has no field, an empty section takes the defaults with the live spans off, a set value is kept, a wrong value and an address that is not loopback are refused and named, and the file of the repository has the live spans on', () => {
  it('[CFOT-01] a missing key has no field, an empty section has the defaults, and set values stay (valid)', () => {
    expect([decoded({}, 'otel'), decoded({}, 'gauges')]).toStrictEqual([undefined, undefined]);
    expect(decoded({ otel: {} }, 'otel')).toStrictEqual(DEFAULT_OTEL);
    expect(DEFAULT_OTEL.enabled).toBe(false);
    expect(decoded({ gauges: {} }, 'gauges')).toStrictEqual(DEFAULT_GAUGES);
    const set = {
      enabled: true,
      endpoint: 'http://[::1]:4400',
      serviceName: 'director-2',
      sample: 0.5,
      minSpanMs: 0,
      maxSpansPerSecond: 1,
    };
    expect(decoded({ otel: set }, 'otel')).toStrictEqual(set);
    expect(decoded({ gauges: { everySeconds: 0 } }, 'gauges')).toStrictEqual({ everySeconds: 0 });
  });

  it('[CFOT-02] a wrong value is refused by name (invalid)', () => {
    const wrong = {
      enabled: ['true', null],
      endpoint: ['http://collector.example:4318', 'http://localhost:4318', '', 4318],
      serviceName: ['', 'Two words', 'a'.repeat(41)],
      sample: [-0.1, 1.1, '1'],
      minSpanMs: [-1, 0.5],
      maxSpansPerSecond: [0, '500'],
    };
    for (const [key, values] of Object.entries(wrong)) {
      for (const value of values) {
        expect(decoded({ otel: { [key]: value } }, 'otel')).toBe(
          `the config file has no valid otel.${key}`,
        );
      }
    }
    expect(decoded({ gauges: { everySeconds: -1 } }, 'gauges')).toBe(
      'the config file has no valid gauges.everySeconds',
    );
  });

  it('[CFOT-03] a section that is no object is refused (exceptional)', () => {
    for (const value of [true, 'on', null, []]) {
      expect(decoded({ otel: value }, 'otel')).toBe('the config file has no valid otel');
      expect(decoded({ gauges: value }, 'gauges')).toBe('the config file has no valid gauges');
    }
  });

  it('[CFOT-04] the repository config has the live spans on, to the collector of this machine (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? [found.value.otel, found.value.gauges] : []).toStrictEqual([
      { ...DEFAULT_OTEL, enabled: true },
      DEFAULT_GAUGES,
    ]);
  });

  it('[CFOT-5282-1] a limit of 0 has no field, a limit of seven days or more is kept, a smaller or wrong one is refused, and the file of the repository sets 0 (valid, invalid)', () => {
    const limitOf = (days: unknown) => decoded({ otel: { removeFilesAfterDays: days } }, 'otel');
    expect(limitOf(0)).toStrictEqual(DEFAULT_OTEL);
    expect(limitOf(7)).toStrictEqual({ ...DEFAULT_OTEL, removeFilesAfterDays: 7 });
    for (const days of [6, 1, -1, 7.5, '7', null]) {
      expect(limitOf(days)).toBe('the config file has no valid otel.removeFilesAfterDays');
    }
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      otel: { removeFilesAfterDays: 0 },
    });
  });
});
