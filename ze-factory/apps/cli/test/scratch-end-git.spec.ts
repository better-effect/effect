import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import { finishBench, prepareFiles, runFinish } from '@better-effect/zf-director/testkit';
import type { FinishBench, FinishSeed } from '@better-effect/zf-director/testkit';
import { SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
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

const LIST_FILE = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const KEEP_END = {
  from: 'release',
  outcome: 'stopped',
  cause: 'stopped-by-a-person',
  keepWorktree: true,
  stopping: 'drain',
} as const;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function snapshotOf(folder: string, base = folder): Readonly<Record<string, string>> {
  const entries: [string, string][] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) entries.push(...Object.entries(snapshotOf(full, base)));
    else entries.push([path.relative(base, full), readFileSync(full, 'utf8')]);
  }
  return Object.fromEntries(entries.toSorted(([left], [right]) => left.localeCompare(right)));
}

describe('scratch pass at the end of an order on real git: unit tests generated from this BDD description. Given a main clone, an issue branch on the remote and detached scratch worktrees that the run listed, made with real git, When the order ends in a way that keeps its own worktree, Then a scratch with a merge in progress is kept as it is: MERGE_HEAD stays, every file of the work tree is equal byte for byte, an ignored file at a path that the merge deleted is not overwritten, the runner never runs git merge --abort, and the log names the reason (ADSE-01). Given a scratch that looks clean but holds an edit behind an assume-unchanged or skip-worktree flag, Then it is kept with the edit and the hidden path in the reason (ADSE-02). Given a clean scratch, Then the plain remove takes it and no scratch-kept event is written (ADSE-03). Given scratches in a repository whose config sets core.fsmonitor to a script and core.hooksPath to hooks that write a marker file, Then the pass over a clean and a dirty scratch writes no marker file (ADSE-04).', () => {
  let root = '';
  let main = '';
  let real: GitPort;
  let calls: string[] = [];

  const scratchRoot = (): string =>
    path.join(main, '.worktrees', 'scratch', SAMPLE_RUN.replaceAll('/', '-'));

  const scratchOf = (name: string, from = 'origin/issue-1'): string => {
    const folder = path.join(scratchRoot(), name);
    mkdirSync(scratchRoot(), { recursive: true });
    sh(main, 'worktree', 'add', '--detach', folder, from);
    return folder;
  };

  const markAll = async (folders: readonly string[]): Promise<void> => {
    for (const folder of folders) {
      expect((await run(real.markWorktree(folder, SAMPLE_RUN, 'inst-a'))).kind).toBe('ok');
    }
  };

  const ended = async (
    folders: readonly string[],
  ): Promise<{ readonly bench: FinishBench; readonly kept: readonly unknown[] }> => {
    await markAll(folders);
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      texts: {
        [LIST_FILE]: folders
          .map((folder) => `${JSON.stringify({ path: folder, ref: 'issue-branch' })}\n`)
          .join(''),
      },
    };
    const bench = finishBench(seed);
    const recording: GitPort = {
      ...real,
      abortMerge: (cwd) => {
        calls.push('abortMerge');
        return real.abortMerge(cwd);
      },
    };
    const wired: FinishBench = {
      ...bench,
      deps: { ...bench.deps, git: recording, mainClone: main, worktreesFolder: '.worktrees' },
    };
    await prepareFiles(wired, seed);
    await runFinish(wired, KEEP_END);
    return {
      bench: wired,
      kept: wired.log.events
        .filter((event) => event.event === 'scratch-kept')
        .map((event) => event.detail),
    };
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-end-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    calls = [];
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    writeFileSync(path.join(main, 'gone.txt'), 'tracked\n');
    writeFileSync(path.join(main, '.gitignore'), 'gone.txt\nsecret.env\n');
    sh(main, 'add', '-f', 'file.txt', 'gone.txt', '.gitignore');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    sh(main, 'checkout', '-b', 'issue-1');
    writeFileSync(path.join(main, 'file.txt'), 'issue\n');
    sh(main, 'commit', '-am', 'issue change');
    sh(main, 'push', 'origin', 'issue-1');
    sh(main, 'checkout', 'main');
    sh(main, 'rm', '-q', 'gone.txt');
    writeFileSync(path.join(main, 'file.txt'), 'main\n');
    sh(main, 'commit', '-am', 'main change and delete');
    sh(main, 'push', 'origin', 'main');
    real = gitPort({
      mainClone: main,
      exec: execOf(ENVIRONMENT),
      network: { kind: 'url', url: origin },
    });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADSE-01] a scratch with a merge in progress is kept untouched: MERGE_HEAD stays, all bytes are equal, an ignored file at a deleted path survives, no hook of the model runs and no merge abort runs (invalid)', async () => {
    const scratch = scratchOf('scratch-merge');
    const merged = await run(real.merge(scratch, 'origin/main', 'no-commit-no-ff'));
    expect(merged).toStrictEqual({ kind: 'ok', value: 'conflict' });
    expect(existsSync(path.join(scratch, 'gone.txt'))).toBe(false);
    writeFileSync(path.join(scratch, 'gone.txt'), 'the model keeps this ignored file\n');
    writeFileSync(path.join(scratch, 'secret.env'), 'TOKEN=1\n');
    const hooks = path.join(root, 'hooks');
    mkdirSync(hooks);
    for (const name of ['reference-transaction', 'post-checkout', 'post-merge', 'post-rewrite']) {
      writeFileSync(
        path.join(hooks, name),
        `#!/bin/sh\necho ${name} >> '${path.join(root, 'HOOKRAN')}'\n`,
        { mode: 0o755 },
      );
    }
    sh(main, 'config', 'core.hooksPath', hooks);
    const head = sh(scratch, 'rev-parse', 'HEAD');
    const mergeHead = sh(scratch, 'rev-parse', 'MERGE_HEAD');
    const before = snapshotOf(scratch);
    const { kept } = await ended([scratch]);
    expect(kept).toStrictEqual([
      { path: scratch, reason: 'an operation is in progress in it (MERGE_HEAD)' },
    ]);
    expect(snapshotOf(scratch)).toStrictEqual(before);
    expect(readFileSync(path.join(scratch, 'gone.txt'), 'utf8')).toBe(
      'the model keeps this ignored file\n',
    );
    expect(sh(scratch, 'rev-parse', 'HEAD')).toBe(head);
    expect(sh(scratch, 'rev-parse', 'MERGE_HEAD')).toBe(mergeHead);
    expect(calls).not.toContain('abortMerge');
    expect(existsSync(path.join(root, 'HOOKRAN'))).toBe(false);
  });

  it('[ADSE-02] a scratch that looks clean but holds an edit behind an assume-unchanged or skip-worktree flag is kept with the edit and the hidden path in the reason (invalid)', async () => {
    const flags: readonly string[] = ['--assume-unchanged', '--skip-worktree'];
    const scratches = flags.map((flag, at) => {
      const scratch = scratchOf(`scratch-hidden-${String(at)}`);
      sh(scratch, 'update-index', flag, 'file.txt');
      writeFileSync(path.join(scratch, 'file.txt'), `precious edit ${String(at)}\n`);
      expect(sh(scratch, 'status', '--porcelain')).toBe('');
      return scratch;
    });
    const before = scratches.map((scratch) => snapshotOf(scratch));
    const { kept } = await ended(scratches);
    expect(kept).toStrictEqual(
      scratches.map((scratch) => ({
        path: scratch,
        reason: `${scratch} has an edit that git does not see in file.txt, which is marked assume-unchanged or skip-worktree`,
      })),
    );
    expect(scratches.map((scratch) => snapshotOf(scratch))).toStrictEqual(before);
    expect(scratches.every((scratch) => existsSync(scratch))).toBe(true);
  });

  it('[ADSE-03] a clean scratch is removed with the plain remove and writes no scratch-kept event (valid)', async () => {
    const scratch = scratchOf('scratch-clean', 'origin/main');
    const { kept } = await ended([scratch]);
    expect(kept).toStrictEqual([]);
    expect(existsSync(scratch)).toBe(false);
    expect(sh(main, 'worktree', 'list', '--porcelain')).not.toContain('scratch-clean');
  });

  it('[ADSE-04] the status, diff, stage and remove calls of the pass run no fsmonitor command and no hook that the model configured in the scratch (invalid)', async () => {
    const clean = scratchOf('scratch-clean-code', 'origin/main');
    const dirty = scratchOf('scratch-dirty-code', 'origin/main');
    writeFileSync(path.join(dirty, 'new.txt'), 'work\n');
    const marker = path.join(root, 'MODELCODE');
    const hooks = path.join(root, 'model-hooks');
    mkdirSync(hooks);
    for (const name of ['reference-transaction', 'post-checkout', 'post-merge', 'pre-push']) {
      writeFileSync(path.join(hooks, name), `#!/bin/sh\necho ${name} >> '${marker}'\n`, {
        mode: 0o755,
      });
    }
    const monitor = path.join(root, 'monitor.sh');
    writeFileSync(monitor, `#!/bin/sh\necho fsmonitor >> '${marker}'\nexit 1\n`, { mode: 0o755 });
    sh(main, 'config', 'core.hooksPath', hooks);
    sh(main, 'config', 'core.fsmonitor', monitor);
    await ended([clean, dirty]);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(clean)).toBe(false);
  });
});
