import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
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

describe('scratch save on real git: unit tests generated from this BDD description. Given a main clone and a detached scratch worktree with real git. When the runner saves the changes of the scratch as a patch and removes it with force. Then a nested repository, an embedded worktree and a rebase in progress keep the scratch whole with all their work, bytes that are no UTF-8 come back byte for byte from the patch file that git wrote, a cut file is caught before the removal, and the base sha is in a side file so that the patch applies in a fresh worktree at that base.', () => {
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
      reason: `the patch of ${scratch} was not saved or not read back`,
    });
    expect(existsSync(scratch)).toBe(true);
  });

  it('[ADSG-06] a patch file that was cut is caught by the apply check before the removal (exceptional)', async () => {
    const scratch = worktree('scratch-cut');
    writeFileSync(path.join(scratch, 'new.txt'), 'x\n'.repeat(200));
    const cutting: PatchSink = {
      fileOf: () => async () => Promise.resolve(ok(path.join(root, 'cut.patch'))),
      seal: () => async () => Promise.resolve(ok(true)),
    };
    const cutGit: GitPort = {
      ...git,
      writePatch: (cwd, file) => {
        const writing = git.writePatch(cwd, file);
        return async () => {
          const result = await writing({});
          const text = readFileSync(file);
          writeFileSync(file, text.subarray(0, Math.floor(text.length / 2)));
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
});
