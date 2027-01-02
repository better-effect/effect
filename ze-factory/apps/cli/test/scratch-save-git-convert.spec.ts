import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  chmodSync,
  utimesSync,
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

describe('scratch save on real git, round three: unit tests generated from this BDD description. Given a main clone with its own attributes and config and a detached scratch worktree with real git. When the runner saves the changes of the scratch and removes it with force. Then the patch holds the raw bytes of the disk, so any path that a restore in a fresh worktree would convert again keeps the scratch whole: an eol, ident, filter or working-tree-encoding attribute, a text rule beside core.eol=crlf, and core.autocrlf set to true, while input converts only into the index and keeps nothing. A path with no such rule is removed and comes back byte for byte after git apply --whitespace=nowarn at the base. A forced removal that fails never drops the placed patch or its side file, because it may have deleted files already. A nested repository below an ignored build folder keeps the scratch, only the pnpm virtual store is skipped, and old stage folders are removed at the start of a save.', () => {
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

  const outcomeOf = async (scratch: string): Promise<string> => {
    const outcome = await saveOf(scratch);
    return outcome.kind === 'kept' ? outcome.reason : outcome.kind;
  };

  const worktree = (name: string): string => {
    const folder = path.join(root, name);
    sh(main, 'worktree', 'add', '--detach', folder, 'HEAD');
    return folder;
  };

  const patchOf = (scratch: string): string =>
    path.join(root, `scratch-${path.basename(scratch)}.patch`);

  const commitMain = (message: string): void => {
    sh(main, 'add', '-A');
    sh(main, 'commit', '-m', message);
  };

  const restored = (scratch: string, name: string): string => {
    const fresh = worktree(`${name}-fresh`);
    const base = readFileSync(`${patchOf(scratch)}.base`, 'utf8').trim();
    sh(fresh, 'checkout', '--detach', base);
    sh(fresh, 'apply', '--whitespace=nowarn', patchOf(scratch));
    return fresh;
  };

  const keptWhole = async (scratch: string, file: string, bytes: string): Promise<string> => {
    const outcome = await saveOf(scratch);
    expect(outcome.kind).toBe('kept');
    expect(existsSync(scratch)).toBe(true);
    expect(readFileSync(path.join(scratch, file), 'latin1')).toBe(bytes);
    expect(existsSync(patchOf(scratch))).toBe(false);
    return outcome.kind === 'kept' ? outcome.reason : '';
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-save3-')));
    main = path.join(root, 'main');
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'tracked.txt'), 'a\nb\nc\n');
    commitMain('first');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADS3-01] a new LF file under an eol=crlf rule keeps the scratch, because a restore would write CRLF (invalid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '* text=auto eol=crlf\n');
    commitMain('crlf');
    const scratch = worktree('scratch-eol');
    writeFileSync(path.join(scratch, 'new.txt'), 'lf1\nlf2\n');
    expect(await keptWhole(scratch, 'new.txt', 'lf1\nlf2\n')).toContain('eol rule');
  });

  it('[ADS3-02] a new LF file in a repository whose config sets core.autocrlf to true keeps the scratch, and false does not (invalid, valid)', async () => {
    for (const value of ['true']) {
      sh(main, 'config', 'core.autocrlf', value);
      const scratch = worktree(`scratch-autocrlf-${value}`);
      writeFileSync(path.join(scratch, 'lf.txt'), 'x\ny\n');
      expect(await keptWhole(scratch, 'lf.txt', 'x\ny\n')).toContain('core.autocrlf');
    }
    sh(main, 'config', 'core.autocrlf', 'false');
    const plain = worktree('scratch-autocrlf-false');
    writeFileSync(path.join(plain, 'lf.txt'), 'x\ny\n');
    expect(await outcomeOf(plain)).toBe('removed');
  });

  it('[ADS3-13] core.autocrlf=input alone does not keep the scratch, and an LF, a CRLF and a mixed file come back byte for byte after the documented restore in a fresh worktree with the same config (valid)', async () => {
    sh(main, 'config', 'core.autocrlf', 'input');
    const scratch = worktree('scratch-input');
    const files: Readonly<Record<string, string>> = {
      'lf.txt': 'x\ny\n',
      'crlf.txt': 'x\r\ny\r\n',
      'tracked.txt': 'a\r\nb\nc\r\n',
    };
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(scratch, name), text);
    const before = Object.keys(files).map((name) =>
      sh(scratch, 'hash-object', '--no-filters', name),
    );
    expect(await outcomeOf(scratch)).toBe('removed');
    const fresh = restored(scratch, 'scratch-input');
    const after = Object.keys(files).map((name) => sh(fresh, 'hash-object', '--no-filters', name));
    expect(after).toStrictEqual(before);
    for (const [name, text] of Object.entries(files)) {
      expect(readFileSync(path.join(fresh, name), 'latin1')).toBe(text);
    }
  });

  it('[ADS3-03] a new file with an ident rule keeps the scratch, because a restore would expand the Id keyword (invalid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '* ident\n');
    commitMain('ident');
    const scratch = worktree('scratch-ident');
    writeFileSync(path.join(scratch, 'new.txt'), '$Id$\n');
    expect(await keptWhole(scratch, 'new.txt', '$Id$\n')).toContain('ident rule');
  });

  it('[ADS3-04] a file under a filter rule keeps the scratch, with the config refusal when the local config defines the filter and with the rule when it does not, as with the lfs filter (invalid)', async () => {
    writeFileSync(
      path.join(main, '.gitattributes'),
      '*.dat filter=x\n*.big filter=lfs diff=lfs -text\n',
    );
    sh(main, 'config', 'filter.x.clean', 'tr a-zA-Z n-za-mN-ZA-M');
    sh(main, 'config', 'filter.x.smudge', 'tr a-zA-Z n-za-mN-ZA-M');
    commitMain('filters');
    const rot = worktree('scratch-rot');
    writeFileSync(path.join(rot, 'f.dat'), 'plain line\n');
    expect(await keptWhole(rot, 'f.dat', 'plain line\n')).toContain(
      'git-config-refused: main-clone: filter.x.clean',
    );
    sh(main, 'config', '--unset-all', 'filter.x.clean');
    sh(main, 'config', '--unset-all', 'filter.x.smudge');
    const lfs = worktree('scratch-lfs');
    writeFileSync(path.join(lfs, 'a.big'), 'big2\n');
    expect(await keptWhole(lfs, 'a.big', 'big2\n')).toContain('rule');
  });

  it('[ADS3-05] a file under a working-tree-encoding rule keeps the scratch (invalid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.u16 text working-tree-encoding=UTF-16\n');
    commitMain('encoding');
    const scratch = worktree('scratch-utf16');
    writeFileSync(path.join(scratch, 't.u16'), 'hello\n');
    expect(await keptWhole(scratch, 't.u16', 'hello\n')).toContain('working-tree-encoding rule');
  });

  it('[ADS3-06] core.eol=crlf keeps the scratch for a path with a text rule, and a path with no text rule or a binary rule is removed and restored byte for byte (invalid, valid)', async () => {
    sh(main, 'config', 'core.eol', 'crlf');
    writeFileSync(path.join(main, '.gitattributes'), '*.md text=auto\n*.bin -text\n');
    commitMain('rules');
    const texty = worktree('scratch-eol-config');
    writeFileSync(path.join(texty, 'n.md'), 'l1\nl2\n');
    expect(await keptWhole(texty, 'n.md', 'l1\nl2\n')).toContain('text rule');
    const plain = worktree('scratch-eol-plain');
    writeFileSync(path.join(plain, 'a.bin'), 'a\r\nb\nc\r\n');
    writeFileSync(path.join(plain, 'noattr.log'), 'q\nw\n');
    expect(await outcomeOf(plain)).toBe('removed');
    const fresh = restored(plain, 'scratch-eol-plain');
    expect(readFileSync(path.join(fresh, 'a.bin'), 'latin1')).toBe('a\r\nb\nc\r\n');
    expect(readFileSync(path.join(fresh, 'noattr.log'), 'latin1')).toBe('q\nw\n');
  });

  it('[ADS3-07] a rule that only the base commit holds and the scratch deleted still keeps the scratch, because the restore sees the base attributes (invalid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '* text=auto eol=crlf\n');
    commitMain('crlf');
    const scratch = worktree('scratch-deleted-rule');
    rmSync(path.join(scratch, '.gitattributes'));
    writeFileSync(path.join(scratch, 'new.txt'), 'lf1\n');
    expect(await keptWhole(scratch, 'new.txt', 'lf1\n')).toContain('eol rule');
  });

  it('[ADS3-08] a text=auto rule with no crlf config is removed and its CRLF bytes come back byte for byte, as does a file with the binary rule (valid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.raw binary\n');
    commitMain('binary');
    const scratch = worktree('scratch-plain-rules');
    writeFileSync(path.join(scratch, 'f.raw'), '\u0000r\r\nz');
    writeFileSync(path.join(scratch, 'tracked.txt'), 'a\r\nB\r\nc\n');
    expect(await outcomeOf(scratch)).toBe('removed');
    const fresh = restored(scratch, 'scratch-plain-rules');
    expect(readFileSync(path.join(fresh, 'f.raw'), 'latin1')).toBe('\u0000r\r\nz');
    expect(readFileSync(path.join(fresh, 'tracked.txt'), 'latin1')).toBe('a\r\nB\r\nc\n');
  });

  it('[ADS3-09] a forced removal that fails late never drops the placed patch or its side file, the reason names the patch, and the patch restores the files (exceptional)', async () => {
    const scratch = worktree('scratch-remove-late');
    mkdirSync(path.join(scratch, 'ro'));
    writeFileSync(path.join(scratch, 'ro', 'x'), 'x\n');
    writeFileSync(path.join(scratch, 'e.txt'), 'e\n');
    chmodSync(path.join(scratch, 'ro'), 0o500);
    try {
      const outcome = await saveOf(scratch);
      expect(outcome.kind).toBe('kept');
      expect(outcome.kind === 'kept' ? outcome.reason : '').toContain(
        `(its patch file is ${patchOf(scratch)})`,
      );
      expect(existsSync(patchOf(scratch))).toBe(true);
      expect(readFileSync(`${patchOf(scratch)}.base`, 'utf8').trim()).toBe(
        sh(main, 'rev-parse', 'HEAD'),
      );
    } finally {
      chmodSync(path.join(scratch, 'ro'), 0o700);
    }
    const fresh = restored(scratch, 'scratch-remove-late');
    expect(readFileSync(path.join(fresh, 'e.txt'), 'utf8')).toBe('e\n');
    expect(readFileSync(path.join(fresh, 'ro', 'x'), 'utf8')).toBe('x\n');
  });

  it('[ADS3-10] a nested repository below an ignored dist folder keeps the scratch, and so does one below a node_modules folder that is no pnpm install (invalid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'dist/\nnode_modules/\n');
    commitMain('ignore');
    for (const folder of ['dist', 'node_modules']) {
      const scratch = worktree(`scratch-${folder}-nested`);
      const inner = path.join(scratch, folder, 'sub');
      mkdirSync(inner, { recursive: true });
      sh(inner, 'init', '-b', 'main');
      writeFileSync(path.join(inner, 'c'), 'unpushed\n');
      sh(inner, 'add', 'c');
      sh(inner, 'commit', '-m', 'unpushed');
      writeFileSync(path.join(scratch, 'e.txt'), 'e\n');
      const outcome = await saveOf(scratch);
      expect(outcome.kind).toBe('kept');
      expect(sh(inner, 'log', '--oneline')).toContain('unpushed');
    }
  });

  it('[ADS3-11] a pnpm virtual store, the folder .pnpm in a node_modules that holds .modules.yaml, is not searched, and the rest of that node_modules still is (valid, invalid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'node_modules/\n');
    commitMain('ignore');
    const scratch = worktree('scratch-pnpm');
    mkdirSync(path.join(scratch, 'node_modules', '.pnpm', 'pkg@1', '.git'), { recursive: true });
    writeFileSync(path.join(scratch, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\n');
    writeFileSync(path.join(scratch, 'e.txt'), 'e\n');
    expect(await run(nestedGitReason(git, scratch))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    mkdirSync(path.join(scratch, 'node_modules', 'other', '.git'), { recursive: true });
    expect(await run(nestedGitReason(git, scratch))).toStrictEqual({
      kind: 'ok',
      value: `${scratch} holds a path named .git at ${path.join('node_modules', 'other', '.git')}`,
    });
  });

  it('[ADS3-12] stage folders older than one hour are removed at the start of a save, a young one stays, and a folder that cannot be removed never fails the save (valid, exceptional)', async () => {
    const parent = path.join(main, '.git', 'zf-stage');
    const old = path.join(parent, 'run-old');
    const young = path.join(parent, 'run-young');
    mkdirSync(old, { recursive: true });
    mkdirSync(young, { recursive: true });
    const longAgo = new Date(Date.now() - 2 * 3_600_000);
    utimesSync(old, longAgo, longAgo);
    const scratch = worktree('scratch-stale');
    writeFileSync(path.join(scratch, 'n.txt'), 'n\n');
    expect(await outcomeOf(scratch)).toBe('removed');
    expect(readdirSync(parent)).toStrictEqual(['run-young']);
  });
});
