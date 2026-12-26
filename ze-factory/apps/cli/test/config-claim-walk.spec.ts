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

describe('config key claimWalk: unit tests generated from this BDD description: Given the text of a config file with or without the key claimWalk, When the start decodes the config, Then a missing key leaves the field out, an empty section gives 40 fresh reads, a whole number from 0 is kept (CCWK-01, CCWK-02); a section that is no object names claimWalk and any other value names claimWalk.freshReads (CCWK-03, CCWK-04); and the file of the repository turns the cap off with 0 and holds a queue wait of 5 minutes (CCWK-05); and queueWaitMinutes is kept from 0 and any other value is named (CCWK-06, CCWK-07), the flag findPull is read the same way (CCWK-08), and warmWidth is kept from 1 (CCWK-09), and the flag stopOnLimit is read like findPull (CCWK-10), and so is the flag listSlots (CCWK-11), and writeWidth and laneWaitSeconds are kept from 0 and shareNewWork is a flag (CCWK-12), and parallelClaims is kept from 0 and is not in the file of the repository (CCWK-13)', () => {
  it('[CCWK-01] a config with no claimWalk key has no field, and an empty section gives the default (valid)', () => {
    expect(walkOf({})).toBeUndefined();
    expect(walkOf({ claimWalk: {} })).toStrictEqual({ freshReads: 40 });
    expect(claimWalkIn({}, [])).toStrictEqual({});
  });

  it('[CCWK-02] a whole number from 0 is kept as written (valid)', () => {
    for (const freshReads of [0, 1, 7, 500]) {
      expect(walkOf({ claimWalk: { freshReads } })).toStrictEqual({ freshReads });
    }
  });

  it('[CCWK-03] a section that is no object is refused with claimWalk named (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ claimWalk: value })).toBe('the config file has no valid claimWalk');
    }
  });

  it('[CCWK-04] a value that is no whole number from 0 is refused with claimWalk.freshReads named (invalid)', () => {
    for (const freshReads of [-1, 1.5, '40', null, []]) {
      expect(messageOf({ claimWalk: { freshReads } })).toBe(
        'the config file has no valid claimWalk.freshReads',
      );
    }
  });

  it('[CCWK-05] the repository config holds no cap on the fresh reads and a queue wait of 5 minutes (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.claimWalk : undefined).toStrictEqual({
      freshReads: 0,
      queueWaitMinutes: 5,
      findPull: true,
      warmWidth: 25,
      stopOnLimit: true,
      listSlots: true,
      writeWidth: 3,
      laneWaitSeconds: 60,
      shareNewWork: true,
    });
  });

  it('[CCWK-08] findPull is kept when it is true, is left out when it is false, and is refused by name when it is no boolean (valid, invalid)', () => {
    expect(walkOf({ claimWalk: { findPull: true } })).toStrictEqual({
      freshReads: 40,
      findPull: true,
    });
    expect(walkOf({ claimWalk: { findPull: false } })).toStrictEqual({ freshReads: 40 });
    for (const findPull of ['yes', 1, null]) {
      expect(messageOf({ claimWalk: { findPull } })).toBe(
        'the config file has no valid claimWalk.findPull',
      );
    }
  });

  it('[CCWK-09] warmWidth is kept from 1, and any other value is refused by name (valid, invalid)', () => {
    for (const warmWidth of [1, 25]) {
      expect(walkOf({ claimWalk: { warmWidth } })).toStrictEqual({ freshReads: 40, warmWidth });
    }
    for (const warmWidth of [0, 2.5, '25', null]) {
      expect(messageOf({ claimWalk: { warmWidth } })).toBe(
        'the config file has no valid claimWalk.warmWidth',
      );
    }
  });

  it('[CCWK-06] a queue wait of 0 or more minutes is kept, and a missing one stays out (valid)', () => {
    for (const queueWaitMinutes of [0, 5, 60]) {
      expect(walkOf({ claimWalk: { queueWaitMinutes } })).toStrictEqual({
        freshReads: 40,
        queueWaitMinutes,
      });
    }
    expect(walkOf({ claimWalk: { freshReads: 3 } })).toStrictEqual({ freshReads: 3 });
  });

  it('[CCWK-07] a queue wait that is no whole number from 0 is refused, and two wrong values are both named (invalid)', () => {
    for (const queueWaitMinutes of [-1, 1.5, '5', null, []]) {
      expect(messageOf({ claimWalk: { queueWaitMinutes } })).toBe(
        'the config file has no valid claimWalk.queueWaitMinutes',
      );
    }
    expect(messageOf({ claimWalk: { freshReads: -1, queueWaitMinutes: -1 } })).toBe(
      'the config file has no valid claimWalk.freshReads, claimWalk.queueWaitMinutes',
    );
  });

  it('[CCWK-10] stopOnLimit is kept when it is true, is left out when it is false, and is refused by name when it is no boolean (valid, invalid)', () => {
    expect(walkOf({ claimWalk: { stopOnLimit: true } })).toStrictEqual({
      freshReads: 40,
      stopOnLimit: true,
    });
    expect(walkOf({ claimWalk: { stopOnLimit: false } })).toStrictEqual({ freshReads: 40 });
    expect(messageOf({ claimWalk: { stopOnLimit: 'yes' } })).toBe(
      'the config file has no valid claimWalk.stopOnLimit',
    );
  });

  it('[CCWK-12] writeWidth and laneWaitSeconds are kept from 0, shareNewWork is a flag, and any other value is refused by name (valid, invalid)', () => {
    const keys = { writeWidth: 3, laneWaitSeconds: 60, shareNewWork: true };
    expect(walkOf({ claimWalk: keys })).toStrictEqual({ freshReads: 40, ...keys });
    expect(walkOf({ claimWalk: { writeWidth: 0, shareNewWork: false } })).toStrictEqual({
      freshReads: 40,
      writeWidth: 0,
    });
    expect(
      messageOf({ claimWalk: { writeWidth: -1, laneWaitSeconds: 0.5, shareNewWork: 1 } }),
    ).toBe(
      'the config file has no valid claimWalk.writeWidth, claimWalk.laneWaitSeconds, claimWalk.shareNewWork',
    );
  });

  it('[CCWK-13] parallelClaims is kept from 0, and any other value is refused by name (valid, invalid)', () => {
    for (const parallelClaims of [0, 1, 8]) {
      expect(walkOf({ claimWalk: { parallelClaims } })).toStrictEqual({
        freshReads: 40,
        parallelClaims,
      });
    }
    for (const parallelClaims of [-1, 1.5, '4', null]) {
      expect(messageOf({ claimWalk: { parallelClaims } })).toBe(
        'the config file has no valid claimWalk.parallelClaims',
      );
    }
  });

  it('[CCWK-11] listSlots is kept when it is true, is left out when it is false, and is refused by name when it is no boolean (valid, invalid)', () => {
    expect(walkOf({ claimWalk: { listSlots: true } })).toStrictEqual({
      freshReads: 40,
      listSlots: true,
    });
    expect(walkOf({ claimWalk: { listSlots: false } })).toStrictEqual({ freshReads: 40 });
    expect(messageOf({ claimWalk: { listSlots: 1 } })).toBe(
      'the config file has no valid claimWalk.listSlots',
    );
  });
});
