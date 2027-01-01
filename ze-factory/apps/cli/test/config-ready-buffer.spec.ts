import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_READY_BUFFER } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function foundOf(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

function bufferOf(patch: Record<string, unknown>): unknown {
  const found = foundOf(patch);
  return found.kind === 'ok' ? found.value.readyBuffer : undefined;
}

function configMessageOf(readyBuffer: unknown): string | undefined {
  const found = foundOf({ readyBuffer });
  return found.kind === 'failure' ? found.error.message : undefined;
}

const FULL = { size: 3, parallel: 2, trees: 1, everySeconds: 60, maxAgeMinutes: 30 };

describe('config key readyBuffer: unit tests generated from this BDD description: Given the text of a config file with or without the key readyBuffer, When the start decodes the config, Then a missing key gives no buffer, a full block is kept, a part block gets the defaults for the keys it lacks, a size of 0 is kept and turns the buffer off, a number below its lower bound or no whole number names readyBuffer and the key, all problems come in one line, a block that is no object names readyBuffer, and the file of the repository turns the buffer on with 10 items (CFRB-01 to CFRB-05)', () => {
  it('[CFRB-01] a config with no readyBuffer key gives no readyBuffer field, and the code default is off (valid)', () => {
    const found = foundOf({});
    expect(found.kind === 'ok' ? 'readyBuffer' in found.value : undefined).toBe(false);
    expect(DEFAULT_READY_BUFFER.size).toBe(0);
  });

  it('[CFRB-02] a full block is kept, a part block gets its defaults and a size of 0 stays (valid)', () => {
    expect(bufferOf({ readyBuffer: FULL })).toStrictEqual(FULL);
    expect(bufferOf({ readyBuffer: { size: 4 } })).toStrictEqual({
      ...DEFAULT_READY_BUFFER,
      size: 4,
    });
    expect(bufferOf({ readyBuffer: { size: 0 } })).toStrictEqual(DEFAULT_READY_BUFFER);
  });

  it('[CFRB-03] each bad value names readyBuffer and its key, and all of them come in one line (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ size: -1 }, 'readyBuffer.size'],
      [{ size: 1.5 }, 'readyBuffer.size'],
      [{ size: '2' }, 'readyBuffer.size'],
      [{ parallel: 0 }, 'readyBuffer.parallel'],
      [{ trees: -1 }, 'readyBuffer.trees'],
      [{ everySeconds: 4 }, 'readyBuffer.everySeconds'],
      [{ maxAgeMinutes: 1 }, 'readyBuffer.maxAgeMinutes'],
      [{ size: -1, parallel: 0 }, 'readyBuffer.size, readyBuffer.parallel'],
    ];
    for (const [block, names] of bad) {
      expect(configMessageOf(block)).toBe(`the config file has no valid ${names}`);
    }
  });

  it('[CFRB-04] a block that is no object names readyBuffer (exceptional)', () => {
    for (const value of [5, 'yes', null, [], true]) {
      expect(configMessageOf(value)).toBe('the config file has no valid readyBuffer');
    }
  });

  it('[CFRB-05] the config file of the repository turns the buffer on with 10 items (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.readyBuffer : undefined).toStrictEqual({
      size: 10,
      parallel: 4,
      trees: 3,
      everySeconds: 15,
      maxAgeMinutes: 20,
      keepForRun: true,
    });
  });

  it('[CFRB-06] the switch keepForRun is kept as written, is left out when it is missing, and a value that is no boolean names its key (valid, invalid, exceptional)', () => {
    for (const keepForRun of [true, false]) {
      expect(bufferOf({ readyBuffer: { ...FULL, keepForRun } })).toStrictEqual({
        ...FULL,
        keepForRun,
      });
    }
    expect(bufferOf({ readyBuffer: FULL })).not.toHaveProperty('keepForRun');
    for (const keepForRun of ['yes', null, 1]) {
      expect(configMessageOf({ keepForRun })).toBe(
        'the config file has no valid readyBuffer.keepForRun',
      );
    }
  });
});
