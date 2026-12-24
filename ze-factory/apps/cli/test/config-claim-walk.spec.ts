import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { claimWalkIn } from '../src/cli-config-claim-walk.ts';

function walkOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.claimWalk : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key claimWalk: unit tests generated from this BDD description: Given the text of a config file with or without the key claimWalk, When the start decodes the config, Then a missing key leaves the field out, an empty section gives 40 fresh reads, a whole number from 1 is kept (CCWK-01, CCWK-02); a section that is no object names claimWalk and any other value names claimWalk.freshReads (CCWK-03, CCWK-04); and the file of the repository holds the default (CCWK-05)', () => {
  it('[CCWK-01] a config with no claimWalk key has no field, and an empty section gives the default (valid)', () => {
    expect(walkOf({})).toBeUndefined();
    expect(walkOf({ claimWalk: {} })).toStrictEqual({ freshReads: 40 });
    expect(claimWalkIn({}, [])).toStrictEqual({});
  });

  it('[CCWK-02] a whole number from 1 is kept as written (valid)', () => {
    for (const freshReads of [1, 7, 500]) {
      expect(walkOf({ claimWalk: { freshReads } })).toStrictEqual({ freshReads });
    }
  });

  it('[CCWK-03] a section that is no object is refused with claimWalk named (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ claimWalk: value })).toBe('the config file has no valid claimWalk');
    }
  });

  it('[CCWK-04] a value that is no whole number from 1 is refused with claimWalk.freshReads named (invalid)', () => {
    for (const freshReads of [0, -1, 1.5, '40', null, []]) {
      expect(messageOf({ claimWalk: { freshReads } })).toBe(
        'the config file has no valid claimWalk.freshReads',
      );
    }
  });

  it('[CCWK-05] the repository config holds 40 fresh reads (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.claimWalk : undefined).toStrictEqual({
      freshReads: 40,
    });
  });
});
