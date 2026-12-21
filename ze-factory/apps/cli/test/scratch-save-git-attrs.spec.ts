import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  chmodSync,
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
import { nestedGitReason, saveThenRemoveScratch } from '@better-effect/zf-worktrees';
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

describe('scratch save on real git, round two: unit tests generated from this BDD description. Given a main clone with a tracked symlink and a tracked text file and a detached scratch worktree with real git. When the runner saves the changes of the scratch and removes it with force. Then a type change from a symlink to a regular file under an ident rule and a CRLF edit that a new text=auto rule would fold into an unchanged blob both come back byte for byte from a patch that applies in a fresh worktree, a rule in info/attributes keeps the scratch, a nested path named .GIT or .Git in any letter case keeps the scratch, a reverse apply never fails on whitespace rules of the config, and a forced removal that fails drops the placed patch and its side file and names the patch in the reason.', () => {
  let root = '';
  let main = '';
  let git: GitPort;

  const sink = (folder: string, name: string): PatchSink => ({
    fileOf: () => async () => Promise.resolve(ok(path.join(folder, `scratch-${name}.patch`))),
    seal: (input) => async () => {
      writeFileSync(`${input.file}.base`, `${input.base}\n`);
      return Promise.resolve(ok(readFileSync(input.file).length > 0));
    },
    discard: (file) => async () => {
      rmSync(`${file}.base`, { force: true });
      return Promise.resolve(ok(undefined));
    },
  });

  const saveOf = async (scratch: string): Promise<ScratchSaved> => {
    const name = path.basename(scratch);
    const outcome = await run(
      saveThenRemoveScratch(git, { path: scratch, name, lock: undefined, sink: sink(root, name) }),
    );
    return outcome.kind === 'ok' ? outcome.value : panic(new Error(`save ${outcome.kind}`));
  };

  const worktree = (name: string): string => {
    const folder = path.join(root, name);
    sh(main, 'worktree', 'add', '--detach', folder, 'origin/main');
    return folder;
  };

  const patchOf = (scratch: string): string =>
    path.join(root, `scratch-${path.basename(scratch)}.patch`);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-save2-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    writeFileSync(path.join(main, 'tracked.txt'), 'target\n');
    writeFileSync(path.join(main, 't.txt'), 'a\nb\n');
    symlinkSync('tracked.txt', path.join(main, 'lnk'));
    sh(main, 'add', '-A');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADS2-01] a symlink that became a regular file whose text an ident rule would expand is saved byte for byte, and the patch applies in a fresh worktree (valid)', async () => {
    const scratch = worktree('scratch-typechange');
    const fresh = worktree('scratch-typechange-fresh');
    writeFileSync(path.join(scratch, '.gitattributes'), 'lnk ident\n');
    rmSync(path.join(scratch, 'lnk'));
    writeFileSync(path.join(scratch, 'lnk'), '$Id$\n');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('removed');
    expect(existsSync(scratch)).toBe(false);
    sh(fresh, 'apply', patchOf(scratch));
    expect(lstatSync(path.join(fresh, 'lnk')).isSymbolicLink()).toBe(false);
    expect(readFileSync(path.join(fresh, 'lnk'), 'utf8')).toBe('$Id$\n');
  });

  it('[ADS2-02] a tracked file that gets CRLF bytes beside a new text=auto rule, whose staged blob would be unchanged, is saved with its CRLF bytes and the patch applies in a fresh worktree (valid)', async () => {
    const scratch = worktree('scratch-folded');
    const fresh = worktree('scratch-folded-fresh');
    writeFileSync(path.join(scratch, '.gitattributes'), '* text=auto\n');
    writeFileSync(path.join(scratch, 't.txt'), 'a\r\nb\r\n');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('removed');
    sh(fresh, 'apply', patchOf(scratch));
    expect(readFileSync(path.join(fresh, 't.txt'), 'utf8')).toBe('a\r\nb\r\n');
    expect(readFileSync(path.join(fresh, '.gitattributes'), 'utf8')).toBe('* text=auto\n');
  });

  it('[ADS2-03] a rule in info/attributes of the common git folder keeps the scratch with its work, because the attribute source cannot turn it off (invalid)', async () => {
    const scratch = worktree('scratch-info');
    mkdirSync(path.join(main, '.git', 'info'), { recursive: true });
    writeFileSync(path.join(main, '.git', 'info', 'attributes'), 't.txt text=auto\n');
    writeFileSync(path.join(scratch, 't.txt'), 'a\r\nb\r\n');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('kept');
    expect(readFileSync(path.join(scratch, 't.txt'), 'utf8')).toBe('a\r\nb\r\n');
    expect(existsSync(patchOf(scratch))).toBe(false);
  });

  it('[ADS2-04] a nested path named .GIT or .Git below the root keeps the scratch with its files (invalid)', async () => {
    for (const [at, letters] of ['.GIT', '.Git'].entries()) {
      const scratch = worktree(`scratch-case-${String(at)}`);
      const inner = path.join(scratch, 'deep');
      mkdirSync(inner);
      writeFileSync(path.join(inner, letters), 'gitdir: /nonexistent/place\n');
      writeFileSync(path.join(inner, 'work.txt'), 'precious\n');
      const outcome = await saveOf(scratch);
      expect(outcome).toStrictEqual({
        kind: 'kept',
        reason: `${scratch} holds a path named .git at ${path.join('deep', letters)}`,
      });
      expect(readFileSync(path.join(inner, 'work.txt'), 'utf8')).toBe('precious\n');
    }
  });

  it('[ADS2-05] a scratch whose only content is a nested .git file shows no change and is still kept by the check that runs before the plain removal, and a build folder with a .git inside is skipped (invalid, valid)', async () => {
    const scratch = worktree('scratch-only-nested');
    mkdirSync(path.join(scratch, 'inner'));
    writeFileSync(path.join(scratch, 'inner', '.GIT'), 'gitdir: /nonexistent/place\n');
    expect(await run(nestedGitReason(git, scratch))).toStrictEqual({
      kind: 'ok',
      value: `${scratch} holds a path named .git at ${path.join('inner', '.GIT')}`,
    });
    const skipped = worktree('scratch-build-nested');
    mkdirSync(path.join(skipped, 'node_modules', 'pkg', '.git'), { recursive: true });
    expect(await run(nestedGitReason(git, skipped))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('[ADS2-06] a config that makes the reverse apply fail on whitespace errors does not keep the scratch of a patch that removes a line with trailing blanks (valid)', async () => {
    writeFileSync(path.join(main, 'ws.txt'), 'keep \nline\n');
    sh(main, 'add', 'ws.txt');
    sh(main, 'commit', '-m', 'ws');
    sh(main, 'push', 'origin', 'main');
    sh(main, 'config', 'apply.whitespace', 'error');
    const scratch = worktree('scratch-ws');
    writeFileSync(path.join(scratch, 'ws.txt'), 'line\n');
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('removed');
    expect(existsSync(scratch)).toBe(false);
  });

  it('[ADS2-07] a forced removal that fails removes the placed patch and its side file, keeps the scratch and names the patch file in the reason (exceptional)', async () => {
    const scratch = worktree('scratch-remove-fails');
    mkdirSync(path.join(scratch, 'ro'));
    writeFileSync(path.join(scratch, 'ro', 'x'), 'x\n');
    writeFileSync(path.join(scratch, 'e.txt'), 'e\n');
    chmodSync(path.join(scratch, 'ro'), 0o500);
    try {
      const outcome = await saveOf(scratch);
      expect(outcome.kind).toBe('kept');
      expect(outcome.kind === 'kept' ? outcome.reason : '').toContain(
        `(its patch file was ${patchOf(scratch)})`,
      );
      expect(existsSync(patchOf(scratch))).toBe(false);
      expect(existsSync(`${patchOf(scratch)}.base`)).toBe(false);
      expect(readFileSync(path.join(scratch, 'e.txt'), 'utf8')).toBe('e\n');
    } finally {
      chmodSync(path.join(scratch, 'ro'), 0o700);
    }
  });

  it('[ADS2-08] a leftover stage folder of an older run does not break the save, and no stage folder is left behind after a kept or a removed outcome (exceptional, valid)', async () => {
    const left = path.join(main, '.git', 'zf-stage', 'run-old');
    mkdirSync(left, { recursive: true });
    const removed = worktree('scratch-stage-removed');
    writeFileSync(path.join(removed, 'n.txt'), 'n\n');
    expect((await saveOf(removed)).kind).toBe('removed');
    const keptScratch = worktree('scratch-stage-kept');
    sh(keptScratch, 'update-index', '--assume-unchanged', 'file.txt');
    writeFileSync(path.join(keptScratch, 'file.txt'), 'hidden\n');
    expect((await saveOf(keptScratch)).kind).toBe('kept');
    expect(readdirSync(path.join(main, '.git', 'zf-stage'))).toStrictEqual(['run-old']);
  });
});
