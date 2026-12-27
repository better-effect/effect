import { execFileSync } from 'node:child_process';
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
import { run } from '@better-effect/kernel';
import { gitPort } from '@better-effect/zf-git';
import { directorFiles, execOf } from '@better-effect/zf-host-node';
import { healMainClone } from '@better-effect/zf-worktrees';
import type { HealOutcome } from '@better-effect/zf-worktrees';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const NOW = Date.UTC(2026, 11, 24, 9, 0, 0);
const CASE_MS = 120_000;
const FILE = 'x.txt';

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

interface World {
  readonly main: string;
  readonly home: string;
}

function world(root: string, content: Buffer): World {
  const main = path.join(root, 'main');
  sh(root, 'init', '-q', '-b', 'main', main);
  writeFileSync(path.join(main, FILE), content);
  sh(main, 'add', FILE);
  sh(main, 'commit', '-q', '-m', 'first');
  return { main, home: path.join(root, 'home') };
}

function snapshot(w: World): string {
  const status = sh(w.main, 'status', '--porcelain=v1', '--untracked-files=all');
  const index = sh(w.main, 'ls-files', '-s');
  const bytes = readFileSync(path.join(w.main, FILE)).toString('hex');
  return `${status}|${index}|${bytes}`;
}

async function heal(w: World): Promise<HealOutcome | string> {
  const files = directorFiles({
    home: w.home,
    commonDir: path.join(w.main, '.git'),
    scratchFolder: 'scratch',
    pid: 4242,
    isAlive: () => true,
  });
  const git = gitPort({ mainClone: w.main, exec: execOf(ENVIRONMENT) });
  const result = await run(
    healMainClone({ git, files, mainClone: w.main, home: w.home, now: NOW }),
  );
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('main clone heal on a real repository: unit tests generated from this BDD description: Given a temporary main clone with one committed file, When a stray change is made and the heal runs through the real git port and the real host files, Then a path that git rm --cached left both staged as deleted and untracked is refused before anything is saved or changed, with the same or with other content, a change of a file whose bytes are not UTF-8 is refused before the save because the decoded patch cannot hold those bytes, a tracked file that became a folder with ignored files in it and a tracked folder that became an ignored file are refused before the save because the restore would delete those ignored files, an ignored file beside the restored file does not stop the heal, and in each refusal the index, the status and the bytes of the file stay as they were', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-heal-real-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[MCHR-01] git rm --cached of a file with the HEAD content is refused and the clone is unchanged (invalid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      sh(w.main, 'rm', '-q', '--cached', FILE);
      const before = snapshot(w);
      expect(await heal(w)).toStrictEqual({
        kind: 'failed',
        reason: `tracked-and-untracked: ${FILE}`,
        folder: undefined,
      });
      expect(snapshot(w)).toBe(before);
    },
    CASE_MS,
  );

  it(
    '[MCHR-02] git rm --cached and then an edit of the file is refused and the edit stays in the clone (invalid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      sh(w.main, 'rm', '-q', '--cached', FILE);
      writeFileSync(path.join(w.main, FILE), 'edited\n');
      const before = snapshot(w);
      expect(await heal(w)).toStrictEqual({
        kind: 'failed',
        reason: `tracked-and-untracked: ${FILE}`,
        folder: undefined,
      });
      expect(snapshot(w)).toBe(before);
      expect(readFileSync(path.join(w.main, FILE), 'utf8')).toBe('edited\n');
    },
    CASE_MS,
  );

  it(
    '[MCHR-03] a plain edit of the file is still saved and healed, so that the refusal is only for the overlap (valid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      writeFileSync(path.join(w.main, FILE), 'two\n');
      const outcome = await heal(w);
      expect(typeof outcome === 'string' ? outcome : outcome.kind).toBe('healed');
      expect(readFileSync(path.join(w.main, FILE), 'utf8')).toBe('one\n');
      expect(sh(w.main, 'status', '--porcelain=v1')).toBe('');
    },
    CASE_MS,
  );
  it(
    '[MCHR-04] a change of a Latin-1 file whose bytes are not UTF-8 is refused before the save, and the clone keeps the bytes of the change (invalid)',
    async () => {
      const w = world(root, Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
      writeFileSync(path.join(w.main, FILE), Buffer.from([0x63, 0x61, 0x66, 0xe8, 0x0a]));
      const before = snapshot(w);
      const outcome = await heal(w);
      expect(typeof outcome === 'string' ? outcome : outcome.kind).toBe('failed');
      expect(typeof outcome === 'string' || outcome.kind !== 'failed' ? '' : outcome.reason).toBe(
        `lossy-patch: ${FILE}`,
      );
      expect(snapshot(w)).toBe(before);
      expect(readFileSync(path.join(w.main, FILE))).toStrictEqual(
        Buffer.from([0x63, 0x61, 0x66, 0xe8, 0x0a]),
      );
      expect(existsSync(path.join(w.home, 'main-clone-strays'))).toBe(false);
    },
    CASE_MS,
  );

  it(
    '[MCHR-05] a tracked file that became a folder whose files match an ignore rule is refused before the save, and the ignored file stays (invalid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      writeFileSync(path.join(w.main, 'a'), 'tracked\n');
      writeFileSync(path.join(w.main, '.gitignore'), 'a/*\n');
      sh(w.main, 'add', 'a', '.gitignore');
      sh(w.main, 'commit', '-q', '-m', 'second');
      rmSync(path.join(w.main, 'a'));
      mkdirSync(path.join(w.main, 'a'));
      writeFileSync(path.join(w.main, 'a', 'ignored'), 'keep me\n');
      const before = snapshot(w);
      expect(await heal(w)).toStrictEqual({
        kind: 'failed',
        reason: 'ignored-path: a/ignored',
        folder: undefined,
      });
      expect(snapshot(w)).toBe(before);
      expect(readFileSync(path.join(w.main, 'a', 'ignored'), 'utf8')).toBe('keep me\n');
      expect(existsSync(path.join(w.home, 'main-clone-strays'))).toBe(false);
    },
    CASE_MS,
  );

  it(
    '[MCHR-06] a tracked folder that became an ignored file is refused before the save, and the ignored file stays (invalid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      mkdirSync(path.join(w.main, 'p'));
      writeFileSync(path.join(w.main, 'p', 'b'), 'tracked\n');
      sh(w.main, 'add', 'p/b');
      sh(w.main, 'commit', '-q', '-m', 'second');
      writeFileSync(path.join(w.main, '.git', 'info', 'exclude'), 'p\n');
      rmSync(path.join(w.main, 'p'), { recursive: true });
      writeFileSync(path.join(w.main, 'p'), 'keep me\n');
      const before = snapshot(w);
      expect(await heal(w)).toStrictEqual({
        kind: 'failed',
        reason: 'ignored-path: p',
        folder: undefined,
      });
      expect(snapshot(w)).toBe(before);
      expect(readFileSync(path.join(w.main, 'p'), 'utf8')).toBe('keep me\n');
      expect(existsSync(path.join(w.home, 'main-clone-strays'))).toBe(false);
    },
    CASE_MS,
  );

  it(
    '[MCHR-07] an edit of a tracked file with ignored files beside it and in an ignored folder is healed, and the ignored files stay (valid)',
    async () => {
      const w = world(root, Buffer.from('one\n'));
      writeFileSync(path.join(w.main, '.git', 'info', 'exclude'), '*.bak\nbuild/\n');
      writeFileSync(path.join(w.main, `${FILE}.bak`), 'backup\n');
      mkdirSync(path.join(w.main, 'build'));
      writeFileSync(path.join(w.main, 'build', 'out'), 'built\n');
      writeFileSync(path.join(w.main, FILE), 'two\n');
      const outcome = await heal(w);
      expect(typeof outcome === 'string' ? outcome : outcome.kind).toBe('healed');
      expect(readFileSync(path.join(w.main, FILE), 'utf8')).toBe('one\n');
      expect(readFileSync(path.join(w.main, `${FILE}.bak`), 'utf8')).toBe('backup\n');
      expect(readFileSync(path.join(w.main, 'build', 'out'), 'utf8')).toBe('built\n');
    },
    CASE_MS,
  );
});
