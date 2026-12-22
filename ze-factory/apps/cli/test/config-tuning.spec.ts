import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const TUNING_KEYS = Object.keys(DEFAULT_TUNING);

function withoutTuning(): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => !TUNING_KEYS.includes(key)),
    ),
  );
}

describe('config tuning keys: unit tests generated from this BDD description: Given the text of a config file with none of the tuning keys, When the start decodes the config, Then every tuning field holds the default of today', () => {
  it('[AD-CFT-01] a config with no tuning key decodes to the default tuning and the other fields stay as written (valid)', () => {
    expect(TUNING_KEYS).toContain('maxWorkers');
    const found = decodeConfig(withoutTuning());
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    const tuning = Object.fromEntries(
      TUNING_KEYS.map((key) => [key, Reflect.get(found.value, key)]),
    );
    expect(tuning).toStrictEqual(DEFAULT_TUNING);
    expect(found.value).toStrictEqual(sampleConfig());
  });
});
