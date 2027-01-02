import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import type { PatchSink, ScratchSaved } from '@better-effect/zf-worktrees';
import { saveThenRemoveScratch } from '@better-effect/zf-worktrees';
import type { GitPort } from '@better-effect/zf-ports';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('scratch save on real git: unit tests generated from this BDD description. Given a main clone and a detached scratch worktree with real git. When the runner saves the changes of the scratch as a patch and removes it with force. Then a nested repository, an embedded worktree, a submodule whose diffs are ignored, a path named .git, a forged git file, a rebase, a sequencer or a bisect in progress, a file marked assume-unchanged or skip-worktree, a staged version that the files do not hold, and bytes that a git attribute changes keep the scratch whole with all their work and leave its index as it was, bytes that are no UTF-8 come back byte for byte from the patch file that git wrote, a cut file is caught before the removal even at a file border, a link at the patch path is never written through, and the base sha is in a side file so that the patch applies in a fresh worktree at that base.', () => {
  let root = '';
  let main = '';
  let git: GitPort;
  let saved: { file: string; base: string }[] = [];

  const sink = (folder: string, name: string, empty = false): PatchSink => ({
    fileOf: () => async () => Promise.resolve(ok(path.join(folder, `scratch-${name}.patch`))),
    seal: (input) => async () => {
      saved.push(input);
      writeFileSync(`${input.file}.base`, `${input.base}\n`);
      return Promise.resolve(ok(!empty && readFileSync(input.file).length > 0));
    },
    discard: (file) => async () => {
      rmSync(`${file}.base`, { force: true });
      return Promise.resolve(ok(undefined));
    },
  });

  const saveOf = async (scratch: string, empty = false): Promise<ScratchSaved> => {
    const name = path.basename(scratch);
    const outcome = await run(
      saveThenRemoveScratch(git, {
        path: scratch,
        name,
        lock: undefined,
        sink: sink(root, name, empty),
      }),
    );
    return outcome.kind === 'ok' ? outcome.value : panic(new Error(`save ${outcome.kind}`));
  };

  const worktree = (name: string): string => {
    const folder = path.join(root, name);
    sh(main, 'worktree', 'add', '--detach', folder, 'origin/main');
    return folder;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-save-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    sh(main, 'add', 'file.txt');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
    saved = [];
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADSG-01] a nested repository with its own commit keeps the scratch and all its work, and nothing is removed (invalid)', async () => {
    const scratch = worktree('scratch-nested');
    const nested = path.join(scratch, 'inner');
    mkdirSync(nested);
    sh(nested, 'init', '-b', 'main');
    writeFileSync(path.join(nested, 'work.txt'), 'precious\n');
    sh(nested, 'add', 'work.txt');
    sh(nested, 'commit', '-m', 'inner work');
    const outcome = await saveOf(scratch);
    expect(outcome).toStrictEqual({
      kind: 'kept',
      reason: `${scratch} holds a nested repository or worktree that a patch cannot hold`,
    });
    expect(readFileSync(path.join(nested, 'work.txt'), 'utf8')).toBe('precious\n');
    expect(sh(nested, 'log', '--oneline')).toContain('inner work');
    expect(saved).toStrictEqual([]);
  });

  it('[ADSG-02] an embedded worktree of another branch keeps the scratch whole (invalid)', async () => {
    const scratch = worktree('scratch-embedded');
    sh(main, 'branch', 'topic');
    sh(main, 'worktree', 'add', path.join(scratch, 'inside'), 'topic');
    writeFileSync(path.join(scratch, 'inside', 'note.txt'), 'in a worktree\n');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('kept');
    expect(existsSync(path.join(scratch, 'inside', 'note.txt'))).toBe(true);
  });

  it('[ADSG-03] bytes that are no UTF-8 come back byte for byte from the patch file, the base sha is in the side file, the scratch is removed, and the patch applies in a fresh worktree at the base (valid)', async () => {
    const scratch = worktree('scratch-bytes');
    const fresh = worktree('scratch-fresh');
    const bytes = Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x0a]);
    writeFileSync(path.join(scratch, 'blob.bin'), bytes);
    writeFileSync(path.join(scratch, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    writeFileSync(path.join(scratch, 'file.txt'), 'one\nchanged\n');
    const base = sh(scratch, 'rev-parse', 'HEAD');
    const outcome = await saveOf(scratch);
    const file = path.join(root, 'scratch-scratch-bytes.patch');
    expect(outcome).toStrictEqual({ kind: 'removed', patch: file, base });
    expect(existsSync(scratch)).toBe(false);
    expect(readFileSync(`${file}.base`, 'utf8')).toBe(`${base}\n`);
    expect(sh(fresh, 'rev-parse', 'HEAD')).toBe(base);
    sh(fresh, 'apply', file);
    expect(readFileSync(path.join(fresh, 'blob.bin')).equals(bytes)).toBe(true);
    expect(readFileSync(path.join(fresh, 'latin.txt'))[3]).toBe(0xe9);
    expect(readFileSync(path.join(fresh, 'file.txt'), 'utf8')).toBe('one\nchanged\n');
  });

  it('[ADSG-04] a rebase in progress, with the real commits hanging only on the admin folder of the worktree, keeps the scratch (invalid)', async () => {
    writeFileSync(path.join(main, 'file.txt'), 'main two\n');
    sh(main, 'commit', '-am', 'main two');
    sh(main, 'push', 'origin', 'main');
    const scratch = path.join(root, 'scratch-rebase');
    sh(main, 'worktree', 'add', '--detach', scratch, 'HEAD~1');
    writeFileSync(path.join(scratch, 'file.txt'), 'scratch version\n');
    sh(scratch, 'commit', '-am', 'scratch work');
    spawnSync('git', ['rebase', 'origin/main'], { cwd: scratch, env: ENVIRONMENT });
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('kept');
    expect(outcome.kind === 'kept' ? outcome.reason : '').toContain('an operation is in progress');
    expect(existsSync(scratch)).toBe(true);
    expect(saved).toStrictEqual([]);
  });

  it('[ADSG-05] a patch file that is empty on disk is not sealed and the scratch stays (exceptional)', async () => {
    const scratch = worktree('scratch-empty');
    writeFileSync(path.join(scratch, 'new.txt'), 'x\n');
    const outcome = await saveOf(scratch, true);
    expect(outcome).toStrictEqual({
      kind: 'kept',
      reason: `the patch ${path.join(root, 'scratch-scratch-empty.patch')} of ${scratch} was not saved or not read back`,
    });
    expect(existsSync(scratch)).toBe(true);
    expect(existsSync(path.join(root, 'scratch-scratch-empty.patch'))).toBe(false);
    expect(existsSync(path.join(root, 'scratch-scratch-empty.patch.base'))).toBe(false);
  });

  it('[ADSG-06] a patch file that was cut is caught by the apply check before the removal (exceptional)', async () => {
    const scratch = worktree('scratch-cut');
    writeFileSync(path.join(scratch, 'new.txt'), 'x\n'.repeat(200));
    const cutting: PatchSink = {
      fileOf: () => async () => Promise.resolve(ok(path.join(root, 'cut.patch'))),
      seal: () => async () => Promise.resolve(ok(true)),
      discard: () => async () => Promise.resolve(ok(undefined)),
    };
    const cutGit: GitPort = {
      ...git,
      writePatch: (cwd, index) => {
        const writing = git.writePatch(cwd, index);
        return async () => {
          const result = await writing({});
          if (result.kind !== 'ok') return result;
          const text = readFileSync(result.value);
          writeFileSync(result.value, text.subarray(0, Math.floor(text.length / 2)));
          return result;
        };
      },
    };
    const outcome = await run(
      saveThenRemoveScratch(cutGit, {
        path: scratch,
        name: 'scratch-cut',
        lock: undefined,
        sink: cutting,
      }),
    );
    expect(outcome.kind === 'ok' ? outcome.value.kind : 'x').toBe('kept');
    expect(existsSync(scratch)).toBe(true);
  });

  const dirtyScratch = (name: string, file = 'file.txt', text = 'one\nchanged\n'): string => {
    const scratch = worktree(name);
    writeFileSync(path.join(scratch, file), text);
    return scratch;
  };

  const keptWork = async (scratch: string): Promise<string> => {
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('kept');
    expect(existsSync(scratch)).toBe(true);
    expect(saved).toStrictEqual([]);
    return outcome.kind === 'kept' ? outcome.reason : '';
  };

  const submoduleScratch = (name: string): string => {
    const lib = path.join(root, `lib-${name}`);
    sh(root, 'init', '-b', 'main', lib);
    writeFileSync(path.join(lib, 'l.txt'), 'lib\n');
    sh(lib, 'add', 'l.txt');
    sh(lib, 'commit', '-m', 'lib');
    sh(main, '-c', 'protocol.file.allow=always', 'submodule', 'add', lib, 'lib');
    sh(main, 'commit', '-m', 'add submodule');
    sh(main, 'push', 'origin', 'main');
    const scratch = worktree(name);
    sh(scratch, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init');
    writeFileSync(path.join(scratch, 'lib', 'l.txt'), 'lib\nprecious inner edit\n');
    return scratch;
  };

  it('[ADSG-07] an initialized submodule with an uncommitted edit inside keeps the scratch when the config says diff.ignoreSubmodules=all (invalid)', async () => {
    const scratch = submoduleScratch('scratch-sub-config');
    sh(main, 'config', 'diff.ignoreSubmodules', 'all');
    const reason = await keptWork(scratch);
    expect(reason).toBe(
      `${scratch} holds a nested repository or worktree that a patch cannot hold`,
    );
    expect(readFileSync(path.join(scratch, 'lib', 'l.txt'), 'utf8')).toBe(
      'lib\nprecious inner edit\n',
    );
  });

  it('[ADSG-08] an initialized submodule with an uncommitted edit inside keeps the scratch when .gitmodules says ignore=all, and a changed file beside it does not make the scratch removable (invalid)', async () => {
    const scratch = submoduleScratch('scratch-sub-file');
    sh(scratch, 'config', '-f', '.gitmodules', 'submodule.lib.ignore', 'all');
    writeFileSync(path.join(scratch, 'file.txt'), 'one\nbeside\n');
    await keptWork(scratch);
    expect(readFileSync(path.join(scratch, 'lib', 'l.txt'), 'utf8')).toBe(
      'lib\nprecious inner edit\n',
    );
  });

  it('[ADSG-09] an edit in a file marked assume-unchanged keeps the scratch with the edit and the index as it was (invalid)', async () => {
    const scratch = worktree('scratch-assume');
    sh(scratch, 'update-index', '--assume-unchanged', 'file.txt');
    writeFileSync(path.join(scratch, 'file.txt'), 'hidden edit\n');
    writeFileSync(path.join(scratch, 'other.txt'), 'other\n');
    await keptWork(scratch);
    expect(readFileSync(path.join(scratch, 'file.txt'), 'utf8')).toBe('hidden edit\n');
    expect(sh(scratch, 'diff', '--cached', '--name-only')).toBe('');
  });

  it('[ADSG-10] an edit in a file marked skip-worktree keeps the scratch with the edit (invalid)', async () => {
    const scratch = worktree('scratch-skip');
    sh(scratch, 'update-index', '--skip-worktree', 'file.txt');
    writeFileSync(path.join(scratch, 'file.txt'), 'hidden edit\n');
    writeFileSync(path.join(scratch, 'other.txt'), 'other\n');
    await keptWork(scratch);
    expect(readFileSync(path.join(scratch, 'file.txt'), 'utf8')).toBe('hidden edit\n');
  });

  it('[ADSG-11] a file whose bytes a text=auto rule would change when it is staged is staged with the attribute rules off, so the patch keeps the CRLF bytes and applies byte for byte in a fresh worktree, and the real index is as it was (valid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.txt text=auto\n');
    sh(main, 'add', '.gitattributes');
    sh(main, 'commit', '-m', 'attributes');
    sh(main, 'push', 'origin', 'main');
    const scratch = dirtyScratch('scratch-eol', 'crlf.txt', 'a\r\nb\r\n');
    const fresh = worktree('scratch-eol-fresh');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('removed');
    expect(existsSync(scratch)).toBe(false);
    sh(fresh, 'apply', path.join(root, 'scratch-scratch-eol.patch'));
    expect(readFileSync(path.join(fresh, 'crlf.txt'), 'utf8')).toBe('a\r\nb\r\n');
  });

  it('[ADSG-12] a staged version that the files do not hold keeps the scratch, and the real index is the one the model left (invalid)', async () => {
    const scratch = dirtyScratch('scratch-staged-only', 'file.txt', 'staged version\n');
    sh(scratch, 'add', 'file.txt');
    writeFileSync(path.join(scratch, 'file.txt'), 'working version\n');
    const before = sh(scratch, 'ls-files', '-s');
    const reason = await keptWork(scratch);
    expect(reason).toBe(`${scratch} has a staged version of file.txt that the files do not hold`);
    expect(sh(scratch, 'ls-files', '-s')).toBe(before);
    expect(sh(scratch, 'show', ':file.txt')).toBe('staged version');
  });

  it('[ADSG-13] a scratch that is kept for any reason has no new path staged in its real index (valid)', async () => {
    const scratch = dirtyScratch('scratch-index-free', 'brand-new.txt', 'new\n');
    sh(scratch, 'update-index', '--assume-unchanged', 'file.txt');
    writeFileSync(path.join(scratch, 'file.txt'), 'hidden edit\n');
    await keptWork(scratch);
    expect(sh(scratch, 'diff', '--cached', '--name-only')).toBe('');
    expect(sh(scratch, 'status', '--porcelain')).toContain('?? brand-new.txt');
  });

  it('[ADSG-14] a patch that is cut exactly at the border of a file is caught by the reverse apply into the staged index (exceptional)', async () => {
    const scratch = worktree('scratch-border');
    writeFileSync(path.join(scratch, 'a.txt'), 'first file\n');
    writeFileSync(path.join(scratch, 'b.txt'), 'second file\n');
    const cutting: PatchSink = {
      fileOf: () => async () => Promise.resolve(ok(path.join(root, 'border.patch'))),
      seal: () => async () => Promise.resolve(ok(true)),
      discard: () => async () => Promise.resolve(ok(undefined)),
    };
    const cutGit: GitPort = {
      ...git,
      writePatch: (cwd, index) => {
        const writing = git.writePatch(cwd, index);
        return async () => {
          const result = await writing({});
          if (result.kind !== 'ok') return result;
          const text = readFileSync(result.value, 'utf8');
          writeFileSync(result.value, text.slice(0, text.indexOf('diff --git a/b.txt')));
          return result;
        };
      },
    };
    const outcome = await run(
      saveThenRemoveScratch(cutGit, {
        path: scratch,
        name: 'scratch-border',
        lock: undefined,
        sink: cutting,
      }),
    );
    expect(outcome.kind === 'ok' ? outcome.value.kind : 'x').toBe('kept');
    expect(existsSync(path.join(scratch, 'b.txt'))).toBe(true);
  });

  it('[ADSG-15] a link at the predictable patch path is never written through, the victim file stays whole and the scratch stays (invalid)', async () => {
    const scratch = dirtyScratch('scratch-link');
    const victim = path.join(root, 'victim.txt');
    writeFileSync(victim, 'victim\n');
    symlinkSync(victim, path.join(root, 'scratch-scratch-link.patch'));
    const reason = await keptWork(scratch);
    expect(reason).toContain('cannot be placed');
    expect(readFileSync(victim, 'utf8')).toBe('victim\n');
    expect(lstatSync(path.join(root, 'scratch-scratch-link.patch')).isSymbolicLink()).toBe(true);
  });

  it('[ADSG-16] a nested path named .git that is no valid repository keeps the scratch with its files (invalid)', async () => {
    const scratch = dirtyScratch('scratch-dotgit');
    const inner = path.join(scratch, 'deep', 'inner');
    mkdirSync(inner, { recursive: true });
    writeFileSync(path.join(inner, '.git'), 'gitdir: /nonexistent/place\n');
    writeFileSync(path.join(inner, 'work.txt'), 'precious\n');
    const reason = await keptWork(scratch);
    expect(reason).toBe(
      `${scratch} holds a path named .git at ${path.join('deep', 'inner', '.git')}`,
    );
    expect(readFileSync(path.join(inner, 'work.txt'), 'utf8')).toBe('precious\n');
  });

  it('[ADSG-17] a sequencer folder or a BISECT_START file in the git folder keeps the scratch (invalid)', async () => {
    for (const name of ['sequencer', 'BISECT_START']) {
      const scratch = dirtyScratch(`scratch-${name.toLowerCase()}`);
      const admin = sh(scratch, 'rev-parse', '--absolute-git-dir');
      if (name === 'sequencer') mkdirSync(path.join(admin, name));
      else writeFileSync(path.join(admin, name), 'main\n');
      const outcome = await saveOf(scratch);
      expect(outcome).toStrictEqual({
        kind: 'kept',
        reason: `an operation is in progress in it (${name})`,
      });
      expect(existsSync(scratch)).toBe(true);
    }
  });

  it('[ADSG-18] a git file that a model forged to point at another git folder keeps the scratch, and nothing is read or removed through the fake (exceptional)', async () => {
    const scratch = dirtyScratch('scratch-forged');
    const fake = path.join(root, 'fake.git');
    sh(root, 'init', '--bare', '-b', 'main', fake);
    writeFileSync(path.join(scratch, '.git'), `gitdir: ${fake}\n`);
    const reason = await keptWork(scratch);
    expect(reason).toContain('cannot be read');
    expect(readFileSync(path.join(scratch, 'file.txt'), 'utf8')).toBe('one\nchanged\n');
  });
});
