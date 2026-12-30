import { describe, expect, it } from '@rstest/core';
import { commitAllowOf, isAllowablePath } from '../src/commit-allow-config.ts';

const CI = '.github/workflows/ci.yml';
const ENTRY = { issue: 384, path: CI };

describe('allowed files of an issue: unit tests generated from this BDD description: Given the list commitAllow of the config, When the runner asks for the entries of an issue, Then it gets only the entries with that exact issue number (CAM-01, CAM-02), only a file directly in .github/workflows/ can be allowed (CAM-03), an entry with another path counts as no entry (CAM-04), and no list or an empty list allows nothing (CAM-05)', () => {
  it('[CAM-01] the entries of the issue come back as they are written (valid)', () => {
    const limited = { issue: 384, path: '.github/workflows/b.yaml', addsOnly: ['  x'] };
    expect(commitAllowOf([ENTRY, limited, { issue: 7, path: CI }], 384)).toStrictEqual([
      ENTRY,
      limited,
    ]);
  });

  it('[CAM-02] another issue gets nothing (invalid)', () => {
    for (const issue of [38, 3841, 0, -384, 384.5, Number.NaN]) {
      expect(commitAllowOf([ENTRY], issue)).toStrictEqual([]);
    }
  });

  it('[CAM-03] a workflow file is allowable, and each other path is not (valid, invalid, exceptional)', () => {
    for (const path of [CI, '.github/workflows/runner-gates.yaml']) {
      expect(isAllowablePath(path)).toBe(true);
    }
    for (const path of [
      '',
      '.github/CODEOWNERS',
      '.github/workflows',
      '.github/workflows/',
      '.github/workflows/*.yml',
      '.github/workflows/sub/ci.yml',
      '.github/workflows/../ci.yml',
      '.github/workflows/..yml',
      '.github/workflows/.env.yml',
      '.github/workflows/ci.yml/x',
      '.github/workflows/ci.sh',
      '.GitHub/workflows/ci.yml',
      './.github/workflows/ci.yml',
      '/.github/workflows/ci.yml',
      'a/.github/workflows/ci.yml',
      `${CI}\n`,
      '.github/workflows/c\ti.yml',
      '.github/workflows/c\0i.yml',
      '.git/config',
      '.husky/x',
      '.env',
      'node_modules/a.yml',
      'src/a.ts',
    ]) {
      expect(isAllowablePath(path)).toBe(false);
    }
  });

  it('[CAM-04] an entry for a guarded path counts as no entry, also when it is listed (invalid)', () => {
    for (const path of ['.git/config', '.env', '.husky/x', 'node_modules/x', '../ci.yml']) {
      expect(commitAllowOf([{ issue: 384, path }], 384)).toStrictEqual([]);
    }
  });

  it('[CAM-05] no list and an empty list allow nothing (exceptional)', () => {
    expect(commitAllowOf(undefined, 384)).toStrictEqual([]);
    expect(commitAllowOf([], 384)).toStrictEqual([]);
  });
});
