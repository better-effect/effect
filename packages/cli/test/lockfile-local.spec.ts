import { describe, expect, it } from '@rstest/core';
import { readLockfileEffects } from '../src/check/lockfile-reader.ts';
import { lockfileChains } from '../src/check/lockfile.ts';
import { CLEAN, FOUND, INVALID, KEPT_FOUND, KEPT_INVALID } from './support/lockfile-local.ts';

const okWith = (items: readonly (readonly [string, string])[]): unknown => ({
  kind: 'ok',
  items: items.map(([name, chain]) => ({ name, chain })),
});

describe('lockfile entries of local file dependencies', () => {
  it.each(FOUND)(
    '[LFE-01] the reader gives the Effect packages behind a local entry (%s)',
    (_shape, file, source, items) => {
      expect(readLockfileEffects(file, source)).toStrictEqual(okWith(items));
    },
  );

  it.each(FOUND)(
    '[LFE-02] the walk gives the chains through a local entry (%s)',
    (_shape, file, source, items) => {
      expect(lockfileChains(file, source)).toStrictEqual(items.map(([, chain]) => chain));
    },
  );

  it.each(KEPT_FOUND)(
    '[LFE-03] [regression] a key that holds the package name keeps it (%s)',
    (_shape, file, source, items) => {
      expect(readLockfileEffects(file, source)).toStrictEqual(okWith(items));
      expect(lockfileChains(file, source)).toStrictEqual(items.map(([, chain]) => chain));
    },
  );

  it.each(CLEAN)(
    '[LFE-04] a dependency named effect on another local package is no Effect package (%s)',
    (_shape, file, source) => {
      expect(readLockfileEffects(file, source)).toStrictEqual(okWith([]));
      expect(lockfileChains(file, source)).toStrictEqual([]);
    },
  );

  it.each(INVALID)(
    '[LFE-05] a local entry with no proved package name is invalid (row %s, %s)',
    (_row, file, source, reason) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'invalid', reason });
    },
  );

  it.each(KEPT_INVALID)(
    '[LFE-06] [regression] an entry that no rule can read stays invalid (row %s, %s)',
    (_row, file, source, reason) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'invalid', reason });
    },
  );
});
