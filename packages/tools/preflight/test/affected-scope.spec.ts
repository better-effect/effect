import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { scopedArgs } from '../src/affected-scope.ts';
import type { ScopeSource } from '../src/affected-scope.ts';
import type { PreflightGroup } from '../src/preflight-model.ts';
import { gitScopeSource } from '../src/scope-git.ts';

const LOCK = 'pnpm-lock.yaml';
const ARGS = ['nx', 'affected', '-t', 'test', '--base=origin/main'];

function lock(importers: string, tail = 'packages:\n\n  foo@1.0.0: {}\n'): string {
  return `---\nlockfileVersion: '9.0'\n\nimporters:\n\n${importers}\n${tail}`;
}

const BASE_LOCK = lock(
  "  .:\n    devDependencies:\n      foo:\n        specifier: 'catalog:'\n        version: 1.0.0\n",
);
const LINK_LOCK = lock(
  "  .:\n    devDependencies:\n      '@x/new':\n        specifier: workspace:*\n        version: link:packages/new\n      foo:\n        specifier: 'catalog:'\n        version: 1.0.0\n\n  packages/new: {}\n",
);
const MOVED_LOCK = lock(
  "  .:\n    devDependencies:\n      foo:\n        specifier: 'catalog:'\n        version: 1.0.1\n",
  'packages:\n\n  foo@1.0.1: {}\n',
);

const group: PreflightGroup = {
  name: 'affected',
  command: 'pnpm',
  args: ARGS,
  env: {},
  continueOnFail: false,
  narrowBy: { base: 'origin/main', lockfile: LOCK },
};

function sourceOf(
  parts: Partial<ScopeSource> & { readonly changed?: readonly string[] },
): ScopeSource {
  return {
    mergeBase: parts.mergeBase ?? (() => 'abc'),
    changedSince: parts.changedSince ?? (() => parts.changed),
    lockAt: parts.lockAt ?? (() => BASE_LOCK),
    lockNow: parts.lockNow ?? (() => LINK_LOCK),
  };
}

describe('affected scope: unit tests generated from this BDD description: Given the affected group of the preflight and a source of git facts, When the lockfile moved only workspace links, Then --base=origin/main is replaced by --files with every changed file except the lockfile; and when an external version moved, the lockfile is not listed as changed, or any fact cannot be read, the arguments stay as they were', () => {
  const folders: string[] = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it('[AS-01] a lockfile that moved only a workspace link narrows the scope to the changed files without the lockfile (valid)', () => {
    const made = scopedArgs(
      group,
      sourceOf({ changed: [LOCK, 'package.json', 'packages/new/package.json'] }),
    );
    expect(made.args).toEqual([
      'nx',
      'affected',
      '-t',
      'test',
      '--files=package.json,packages/new/package.json',
    ]);
    expect(made.note).toBe(
      'affected scope is narrow: pnpm-lock.yaml moved only workspace links, 2 files are named in place of --base=origin/main',
    );
  });

  it('[AS-02] a lockfile that moved an external version keeps --base and says why (invalid)', () => {
    const made = scopedArgs(
      group,
      sourceOf({ changed: [LOCK, 'package.json'], lockNow: () => MOVED_LOCK }),
    );
    expect(made.args).toEqual(ARGS);
    expect(made.note).toBe(
      'affected scope stays wide: pnpm-lock.yaml moved a version of an external package',
    );
  });

  it('[AS-03] a change with no lockfile in it keeps --base and says nothing (valid)', () => {
    const made = scopedArgs(group, sourceOf({ changed: ['packages/core/src/a.ts'] }));
    expect(made).toEqual({ args: ARGS, note: undefined });
  });

  it('[AS-04] a group with no narrowBy rule or with no --base argument is left alone (valid)', () => {
    const plain: PreflightGroup = {
      name: 'affected',
      command: 'pnpm',
      args: ARGS,
      env: {},
      continueOnFail: false,
    };
    expect(scopedArgs(plain, sourceOf({ changed: [LOCK] })).args).toEqual(ARGS);
    expect(
      scopedArgs({ ...group, args: ['nx', 'affected'] }, sourceOf({ changed: [LOCK] })).args,
    ).toEqual(['nx', 'affected']);
  });

  it('[AS-05] a merge base, a changed list or a lockfile text that cannot be read keeps --base (exceptional)', () => {
    const files = [LOCK, 'package.json'];
    expect(
      scopedArgs(group, sourceOf({ mergeBase: () => undefined, changed: files })).args,
    ).toEqual(ARGS);
    expect(scopedArgs(group, sourceOf({})).args).toEqual(ARGS);
    expect(scopedArgs(group, sourceOf({ changed: files, lockAt: () => undefined })).args).toEqual(
      ARGS,
    );
    expect(scopedArgs(group, sourceOf({ changed: files, lockNow: () => undefined })).note).toBe(
      'affected scope stays wide: pnpm-lock.yaml cannot be read',
    );
  });

  it('[AS-06] a lockfile that is the only changed file, and a file name with a comma, keep --base (exceptional)', () => {
    expect(scopedArgs(group, sourceOf({ changed: [LOCK] })).args).toEqual(ARGS);
    expect(scopedArgs(group, sourceOf({ changed: [LOCK, 'a,b.ts'] })).args).toEqual(ARGS);
  });

  it('[AS-07] the real git source lists the files changed since the merge base, tracked and untracked, and reads both lockfile texts (valid)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'scope-git-'));
    folders.push(root);
    const run = (...args: readonly string[]): void => {
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: root,
        stdio: 'ignore',
      });
    };
    run('init', '-q', '-b', 'main');
    writeFileSync(path.join(root, LOCK), BASE_LOCK);
    writeFileSync(path.join(root, 'a.txt'), 'a');
    run('add', '.');
    run('commit', '-q', '-m', 'base');
    run('update-ref', 'refs/remotes/origin/main', 'HEAD');
    run('checkout', '-q', '-b', 'topic');
    writeFileSync(path.join(root, LOCK), LINK_LOCK);
    mkdirSync(path.join(root, 'packages', 'new'), { recursive: true });
    writeFileSync(path.join(root, 'packages', 'new', 'package.json'), '{}');
    run('add', LOCK);
    run('commit', '-q', '-m', 'link');
    writeFileSync(path.join(root, 'a.txt'), 'changed');
    const made = scopedArgs(group, gitScopeSource(root));
    expect(made.args.at(-1)).toBe('--files=a.txt,packages/new/package.json');
    expect(made.note).toContain('moved only workspace links');
  });

  it('[AS-08] the real git source gives no merge base for a ref that does not exist, so the scope stays wide (exceptional)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'scope-git-none-'));
    folders.push(root);
    expect(scopedArgs(group, gitScopeSource(root))).toEqual({ args: ARGS, note: undefined });
  });
});
