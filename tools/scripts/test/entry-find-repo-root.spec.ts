import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { RepoRootNotFoundError, findRepoRoot } from '../../../packages/tools/entry/src/index.ts';
import { valueOf } from '@better-effect/tools-test-support/results';

const ERROR_NAME = 'RepoRootNotFoundError';
const TEMP_PREFIX = 'entry-find-repo-root-';
const GIT_NAME = '.git';
const WORKTREE_LINE = 'gitdir: /somewhere/.git/worktrees/x\n';

let root = '';

function folder(...segments: readonly string[]): string {
  const target = path.join(root, ...segments);
  mkdirSync(target, { recursive: true });
  return target;
}

function worktreeFile(directory: string): void {
  writeFileSync(path.join(directory, GIT_NAME), WORKTREE_LINE);
}

function nearestGitFolder(start: string): string | undefined {
  if (existsSync(path.join(start, GIT_NAME))) {
    return start;
  }
  const parent = path.dirname(start);
  return parent === start ? undefined : nearestGitFolder(parent);
}

function outcomeOf(result: Result<string, RepoRootNotFoundError>): object {
  switch (result.kind) {
    case 'ok':
      return { kind: result.kind, value: result.value };
    case 'failure':
      return {
        kind: result.kind,
        isRepoRootError: result.error instanceof RepoRootNotFoundError,
        name: result.error.name,
        cwd: result.error.cwd,
      };
    case 'aborted':
    case 'defect':
      return { kind: result.kind };
    default:
      return result satisfies never;
  }
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), TEMP_PREFIX)));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('findRepoRoot', () => {
  it('[FRR-01] a .git folder in cwd gives cwd', () => {
    folder('repo', GIT_NAME);
    const cwd = folder('repo');
    expect(valueOf(findRepoRoot(cwd))).toBe(cwd);
  });

  it('[FRR-02] a .git folder two levels up gives that folder', () => {
    folder('repo', GIT_NAME);
    const cwd = folder('repo', 'first', 'second');
    expect(valueOf(findRepoRoot(cwd))).toBe(folder('repo'));
  });

  it('[FRR-03] a .git file, as in a linked worktree, gives the folder that holds it', () => {
    const worktree = folder('worktree');
    worktreeFile(worktree);
    const cwd = folder('worktree', 'source');
    expect(valueOf(findRepoRoot(cwd))).toBe(worktree);
  });

  it('[FRR-04] a .git file in a nearer folder wins over a .git folder above', () => {
    folder('checkout', GIT_NAME);
    const worktree = folder('checkout', 'worktree');
    worktreeFile(worktree);
    const cwd = folder('checkout', 'worktree', 'source');
    expect(valueOf(findRepoRoot(cwd))).toBe(worktree);
  });

  it('[FRR-05] a tree with no .git entry fails with RepoRootNotFoundError', () => {
    const cwd = folder('plain');
    const above = nearestGitFolder(cwd);
    const expected =
      above === undefined
        ? { kind: 'failure', isRepoRootError: true, name: ERROR_NAME, cwd }
        : { kind: 'ok', value: above };
    expect(outcomeOf(findRepoRoot(cwd))).toEqual(expected);
  });

  it('[FRR-06] a relative cwd gives an absolute root', () => {
    folder('repo', GIT_NAME);
    const cwd = folder('repo');
    const found = valueOf(findRepoRoot(path.relative(process.cwd(), cwd)));
    expect(path.isAbsolute(found)).toBe(true);
    expect(found).toBe(cwd);
  });
});
