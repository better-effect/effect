import { describe, expect, it } from '@rstest/core';
import { readLockfileEffects } from '../src/check/lockfile-reader.ts';
import { lockfileChains } from '../src/check/lockfile.ts';
import {
  PNPM,
  PROJECT,
  bootLock,
  CONFIG_ENTRY,
  MANAGER_ENTRY,
} from './support/lockfile-samples.ts';
import { FOUND, CLEAN, RECOGNISED } from './support/lockfile-found.ts';
import {
  EMPTY,
  NPM_INVALID,
  PNPM_INVALID,
  YARN_INVALID,
  BOOT_GAPS,
} from './support/lockfile-invalid.ts';

const readerChains = (file: string, source: string): readonly string[] | string => {
  const result = readLockfileEffects(file, source);
  return result.kind === 'invalid' ? result.reason : result.items.map((item) => item.chain);
};

describe('lockfile reader that fails closed', () => {
  it.each(FOUND)(
    '[RL-01] a recognised lockfile gives each Effect package with its real name and chain (%s)',
    (_shape, file, source, items) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({
        kind: 'ok',
        items: items.map(([name, chain]) => ({ name, chain })),
      });
    },
  );

  it.each(CLEAN)(
    '[RL-02] a recognised lockfile without Effect packages gives no item (%s)',
    (_shape, file, source) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'ok', items: [] });
    },
  );

  for (const [row, file, source, reason] of [
    ...EMPTY,
    ...NPM_INVALID,
    ...PNPM_INVALID,
    ...YARN_INVALID,
  ]) {
    it(`[RL-03] a text the reader cannot prove it understands is invalid (row ${row}, ${file})`, () => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'invalid', reason });
    });
  }

  for (const file of ['bun.lock', 'package.json']) {
    it(`[RL-04] a file name the reader does not know is invalid (${file})`, () => {
      expect(readLockfileEffects(file, PROJECT)).toStrictEqual({
        kind: 'invalid',
        reason: `${file} is not a lockfile this reader knows (pnpm-lock.yaml, package-lock.json, yarn.lock)`,
      });
    });
  }

  for (const [shape, file, source] of RECOGNISED) {
    it(`[RL-05] the reader and the walk are one walk (${shape})`, () => {
      const chains = readerChains(file, source);
      expect(lockfileChains(file, source)).toStrictEqual(chains);
    });
  }

  for (const [field, dependency, source] of BOOT_GAPS) {
    it(`[RL-06] a boot dependency of pnpm without an entry makes the lockfile invalid (${field})`, () => {
      const reason: unknown = expect.stringMatching(
        new RegExp(
          `^document 1: importers > \\.[^\\n]* depends on ${dependency}, which has no entry in packages or snapshots$`,
        ),
      );
      expect(readLockfileEffects(PNPM, source)).toStrictEqual({ kind: 'invalid', reason });
    });
  }

  it('[RL-07] boot dependencies with their entries are read', () => {
    expect(readLockfileEffects(PNPM, bootLock(CONFIG_ENTRY, MANAGER_ENTRY))).toStrictEqual({
      kind: 'ok',
      items: [],
    });
  });
});
