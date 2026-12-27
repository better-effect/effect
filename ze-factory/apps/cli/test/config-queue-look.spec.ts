import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const REPOSITORY_FILE = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');

function lookOf(heavyQueue: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
  if (found.kind !== 'ok') return found.error.message;
  const { sharedLook, upkeepLane } = found.value.heavyQueue;
  return { sharedLook, upkeepLane };
}

describe('config keys heavyQueue.sharedLook and .upkeepLane: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then missing keys give no field, so the queue works as before (CQLK-01), valid values are kept (CQLK-02), other values are refused by name (CQLK-03), and the file of the repository sets both (CQLK-04)', () => {
  it('[CQLK-01] missing keys give no field (valid)', () => {
    expect(lookOf({})).toStrictEqual({ sharedLook: undefined, upkeepLane: undefined });
  });

  it('[CQLK-02] valid values are kept (valid)', () => {
    for (const sharedLook of [true, false]) {
      for (const upkeepLane of ['short', 'prepare']) {
        expect(lookOf({ sharedLook, upkeepLane })).toStrictEqual({ sharedLook, upkeepLane });
      }
    }
  });

  it('[CQLK-03] other values are refused by name (invalid, exceptional)', () => {
    for (const sharedLook of [1, 'true', null]) {
      expect(lookOf({ sharedLook })).toBe('the config file has no valid heavyQueue.sharedLook');
    }
    for (const upkeepLane of ['long', '', null, true]) {
      expect(lookOf({ upkeepLane })).toBe('the config file has no valid heavyQueue.upkeepLane');
    }
  });

  it('[CQLK-04] the file of the repository sets both (valid)', () => {
    const found = decodeConfig(readFileSync(REPOSITORY_FILE, 'utf8'));
    expect(found.kind === 'ok' && found.value.heavyQueue).toMatchObject({
      sharedLook: true,
      upkeepLane: 'prepare',
    });
  });
});
