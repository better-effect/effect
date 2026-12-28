import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readLockfileEffects } from '../../../../cli/src/check/lockfile-reader.ts';
import { lockfileChains } from '../../../../cli/src/check/lockfile.ts';
import { PNPM } from '../../../../cli/test/support/lockfile-samples.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SOURCE = readFileSync(path.join(REPO_ROOT, PNPM), 'utf8');

describe('lockfile reader that fails closed', () => {
  it('[RL-02] a recognised lockfile without Effect packages gives no item (this repository)', () => {
    expect(readLockfileEffects(PNPM, SOURCE)).toEqual({ kind: 'ok', items: [] });
  });

  it('[RL-05] the reader and the walk are one walk (this repository)', () => {
    const result = readLockfileEffects(PNPM, SOURCE);
    const chains =
      result.kind === 'invalid' ? result.reason : result.items.map((item) => item.chain);
    expect(lockfileChains(PNPM, SOURCE)).toEqual(chains);
  });
});
