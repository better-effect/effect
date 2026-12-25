import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { FILES_ARG_BYTES, scopedArgs } from '../src/affected-scope.ts';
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

describe('affected scope: unit tests generated from this BDD description: Given the affected group of the preflight and a source of git facts, When the lockfile moved only workspace links, Then --base=origin/main is replaced by --files with every changed file except the lockfile; and when an external version moved, the lockfile is not listed as changed, or any fact cannot be read, or a changed file name has a comma or a line break, the arguments stay as they were, and file names with non-ASCII characters or a tab are listed as plain names', () => {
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

  function linkedRepo(): { readonly root: string; readonly write: (name: string) => void } {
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
    run('add', LOCK);
    run('commit', '-q', '-m', 'link');
    return {
      root,
      write: (name) => {
        writeFileSync(path.join(root, name), 'x');
      },
    };
  }

  it('[AS-07] the real git source lists the files changed since the merge base, tracked and untracked, and reads both lockfile texts (valid)', () => {
    const { root, write } = linkedRepo();
    mkdirSync(path.join(root, 'packages', 'new'), { recursive: true });
    write('packages/new/package.json');
    write('a.txt');
    const made = scopedArgs(group, gitScopeSource(root));
    expect(made.args.at(-1)).toBe('--files=a.txt,packages/new/package.json');
    expect(made.note).toContain('moved only workspace links');
  });

  it('[AS-08] the real git source gives no merge base for a ref that does not exist, so the scope stays wide (exceptional)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'scope-git-none-'));
    folders.push(root);
    expect(scopedArgs(group, gitScopeSource(root))).toEqual({ args: ARGS, note: undefined });
  });

  it('[AS-09] the real git source lists a file name with non-ASCII characters and a tab as the plain name and not as a quoted string (valid)', () => {
    const { root, write } = linkedRepo();
    write('caf\u00e9.txt');
    write('tab\there.txt');
    const files = gitScopeSource(root).changedSince('HEAD');
    expect(files).toEqual(['caf\u00e9.txt', 'tab\there.txt']);
    expect(scopedArgs(group, gitScopeSource(root)).args.at(-1)).toBe(
      '--files=caf\u00e9.txt,tab\there.txt',
    );
  });

  it('[AS-10] a tracked change with a non-ASCII name is listed as the plain name too (valid)', () => {
    const { root, write } = linkedRepo();
    write('d\u00e9j\u00e0.txt');
    execFileSync('git', ['add', 'd\u00e9j\u00e0.txt'], { cwd: root, stdio: 'ignore' });
    expect(gitScopeSource(root).changedSince('HEAD')).toEqual(['d\u00e9j\u00e0.txt']);
  });

  it('[AS-11] a file name with a newline or a comma keeps --base, in the fake source and in a real repository (invalid)', () => {
    expect(scopedArgs(group, sourceOf({ changed: [LOCK, 'a\nb.ts'] })).args).toEqual(ARGS);
    for (const name of ['new\nline.txt', 'com,ma.txt']) {
      const { root, write } = linkedRepo();
      write(name);
      expect(gitScopeSource(root).changedSince('HEAD')).toEqual([name]);
      expect(scopedArgs(group, gitScopeSource(root)).args).toEqual(ARGS);
    }
  });

  it('[AS-12] an empty git output is an empty list and the only changed file being the lockfile keeps --base (exceptional)', () => {
    const { root } = linkedRepo();
    expect(gitScopeSource(root).changedSince('HEAD')).toEqual([]);
    expect(scopedArgs(group, gitScopeSource(root)).args).toEqual(ARGS);
  });
});

describe('affected scope size: unit tests generated from this BDD description: Given a lockfile that moved only workspace links and a long list of changed files, When the preflight builds the one --files argument, Then it measures the UTF-8 bytes of that argument, names the files while the argument stays within FILES_ARG_BYTES, and keeps --base with a note when the argument would be larger, so that spawn never fails with E2BIG on the 128 KiB limit of one argument', () => {
  const PREFIX = '--files=';
  const filesOfSize = (bytes: number, unit: string): readonly string[] => {
    const name = (at: number): string => `${unit}${String(at).padStart(5, '0')}`;
    const each = Buffer.byteLength(name(0)) + 1;
    const count = Math.floor((bytes - Buffer.byteLength(PREFIX)) / each) - 1;
    const files = Array.from({ length: count }, (_, at) => name(at));
    const used = Buffer.byteLength(PREFIX) + count * each - 1;
    return [...files, 'x'.repeat(bytes - used - 1)];
  };

  it('[AFSZ-01] the bound is a named constant well under the 128 KiB limit of one argument (valid)', () => {
    expect(FILES_ARG_BYTES).toBeLessThanOrEqual(96 * 1024);
    expect(FILES_ARG_BYTES).toBeGreaterThan(1024);
  });

  it('[AFSZ-02] a list whose argument is exactly at the bound is named in --files (valid)', () => {
    const files = filesOfSize(FILES_ARG_BYTES, 'packages/a/f');
    const made = scopedArgs(group, sourceOf({ changed: [LOCK, ...files] }));
    const arg = made.args[4] ?? '';
    expect(arg.startsWith(PREFIX)).toBe(true);
    expect(Buffer.byteLength(arg)).toBe(FILES_ARG_BYTES);
  });

  it('[AFSZ-03] a list one byte over the bound keeps --base and says why (invalid)', () => {
    const files = filesOfSize(FILES_ARG_BYTES + 1, 'packages/a/f');
    const made = scopedArgs(group, sourceOf({ changed: [LOCK, ...files] }));
    expect(made.args).toEqual(ARGS);
    expect(made.note).toBe(
      `affected scope stays wide: the --files argument would hold ${String(FILES_ARG_BYTES + 1)} bytes, more than ${String(FILES_ARG_BYTES)}`,
    );
  });

  it('[AFSZ-04] the size counts UTF-8 bytes, not characters, so that a list of non-ASCII names under the bound in characters but over it in bytes keeps --base (exceptional)', () => {
    const files = filesOfSize(FILES_ARG_BYTES + 3, 'packages/\u00e9/f');
    const joined = `${PREFIX}${files.join(',')}`;
    expect(joined.length).toBeLessThan(FILES_ARG_BYTES);
    const made = scopedArgs(group, sourceOf({ changed: [LOCK, ...files] }));
    expect(made.args).toEqual(ARGS);
  });
});
