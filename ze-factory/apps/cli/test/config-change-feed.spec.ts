import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CHANGE_FEED } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function feedOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.changeFeed : found.error.message;
}

describe('config key changeFeed: unit tests generated from this BDD description: Given the text of a config file with or without the key changeFeed, When the start decodes the config, Then a missing key has no field, an empty section is off with 15 and 600 seconds, a set value is kept, a wrong value is refused and named, and the file of the repository keeps the feed off', () => {
  it('[CCFD-01] a missing key has no field, an empty section takes the defaults, and set values are kept (valid)', () => {
    expect(feedOf({})).toBeUndefined();
    expect(feedOf({ changeFeed: {} })).toStrictEqual(DEFAULT_CHANGE_FEED);
    expect(DEFAULT_CHANGE_FEED).toStrictEqual({
      enabled: false,
      everySeconds: 15,
      maxAgeSeconds: 600,
    });
    const set = { enabled: true, everySeconds: 5, maxAgeSeconds: 0 };
    expect(feedOf({ changeFeed: set })).toStrictEqual(set);
  });

  it('[CCFD-02] a section that is no object and a wrong value are refused by name (invalid)', () => {
    for (const changeFeed of [true, 'on', null, []]) {
      expect(feedOf({ changeFeed })).toBe('the config file has no valid changeFeed');
    }
    const wrong = { enabled: ['true', 1, null], everySeconds: [4, 7.5], maxAgeSeconds: [-1, '9'] };
    for (const [key, values] of Object.entries(wrong)) {
      for (const value of values) {
        expect(feedOf({ changeFeed: { [key]: value } })).toBe(
          `the config file has no valid changeFeed.${key}`,
        );
      }
    }
  });

  it('[CCFD-03] the repository config keeps the feed off (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.changeFeed : undefined).toStrictEqual(
      DEFAULT_CHANGE_FEED,
    );
  });
});
