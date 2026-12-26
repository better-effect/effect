import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import { filesAtBase, textAtBase } from './support/branch-base.ts';

const temporary: string[] = [];

afterEach(() => {
  for (const folder of temporary.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function branch(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'branch-base-'));
  temporary.push(root);
  const environment = isolatedGitEnvironment(root);
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { 'docs/a.md': 'old\n', 'docs/b/c.md': 'old\n' }, environment);
  fixtureGit(root, ['switch', '--quiet', '--create', 'work'], environment);
  writeTree(root, { 'docs/a.md': 'new\n', 'docs/d.md': 'new\n' });
  return root;
}

describe('the files at the commit where the branch left main', () => {
  it('[BBS-01] a file and a folder have the content of the base, not of the worktree', () => {
    const root = branch();
    expect(textAtBase('docs/a.md', root, 'main')).toStrictEqual({ kind: 'text', text: 'old\n' });
    expect(filesAtBase('docs', root, 'main')).toStrictEqual(['docs/a.md', 'docs/b/c.md']);
  });

  it('[BBS-02] a file that the base does not hold is absent, and its folder is empty', () => {
    const root = branch();
    expect(textAtBase('docs/d.md', root, 'main')).toStrictEqual({ kind: 'absent' });
    expect(filesAtBase('packages', root, 'main')).toStrictEqual([]);
  });

  it('[BBS-03] a base that the clone does not hold is named, and gives no files', () => {
    const root = branch();
    expect(textAtBase('docs/a.md', root, 'gone')).toStrictEqual({
      kind: 'no-base',
      reason: 'gone is not a ref that this clone holds',
    });
    expect(filesAtBase('docs', root, 'gone')).toStrictEqual([]);
  });
});
