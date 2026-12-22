import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import { endRunnerMerge, recordMerge } from '@better-effect/zf-worktrees';
import type { MergeEnd, ScratchMerge } from '@better-effect/zf-worktrees';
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

describe('scratch merge on real git: unit tests generated from this BDD description. Given a main clone, an issue branch on the remote and a detached scratch worktree where the runner started the merge of origin/main with real git. When the runner records the merge and ends it. Then a merge with conflicts that nobody changed is aborted, the scratch is clean at its head and the plain remove takes it (ADSM-01), a clean merge that is held without a commit is aborted too (ADSM-02), a conflict that the model resolved, a file that the model edited, a file that the model added and keep the merge and the work, and a merge that the model committed needs no abort (ADSM-03, ADSM-04), and a scratch with no merge needs nothing (ADSM-05).', () => {
  let root = '';
  let main = '';
  let git: GitPort;

  const record = async (scratch: string): Promise<ScratchMerge> => {
    const made = await run(recordMerge(git, scratch));
    if (made.kind !== 'ok' || made.value === undefined) return panic(new Error('no record'));
    return made.value;
  };

  const ended = async (scratch: string, merge: ScratchMerge): Promise<MergeEnd> => {
    const out = await run(endRunnerMerge(git, { path: scratch, merge, lock: undefined }));
    return out.kind === 'ok' ? out.value : panic(new Error(`end ${out.kind}`));
  };

  const scratchOf = async (
    name: string,
    conflict: boolean,
    branch = 'issue-1',
  ): Promise<string> => {
    const folder = path.join(root, name);
    sh(main, 'worktree', 'add', '--detach', folder, `origin/${branch}`);
    const merged = await run(git.merge(folder, 'origin/main', 'no-commit-no-ff'));
    expect(merged).toStrictEqual({ kind: 'ok', value: conflict ? 'conflict' : 'merged' });
    return folder;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-merge-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    writeFileSync(path.join(main, 'other.txt'), 'start\n');
    sh(main, 'add', 'file.txt', 'other.txt');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    sh(main, 'checkout', '-b', 'issue-1');
    writeFileSync(path.join(main, 'file.txt'), 'issue\n');
    sh(main, 'commit', '-am', 'issue change');
    sh(main, 'push', 'origin', 'issue-1');
    sh(main, 'checkout', 'main');
    writeFileSync(path.join(main, 'file.txt'), 'main\n');
    sh(main, 'commit', '-am', 'main change');
    sh(main, 'push', 'origin', 'main');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADSM-01] a merge with conflicts that nobody changed is aborted: no MERGE_HEAD, a clean status, the same head, and the plain remove takes the scratch (valid)', async () => {
    const scratch = await scratchOf('scratch-conflict', true);
    const head = sh(scratch, 'rev-parse', 'HEAD');
    const merge = await record(scratch);
    expect(merge.head).toBe(head);
    expect(merge.mergeHead).toBe(sh(main, 'rev-parse', 'origin/main'));
    expect(sh(scratch, 'status', '--porcelain')).toContain('UU file.txt');
    expect(await ended(scratch, merge)).toStrictEqual({
      kind: 'aborted',
      mergeHead: merge.mergeHead,
    });
    expect(sh(scratch, 'status', '--porcelain')).toBe('');
    expect(sh(scratch, 'rev-parse', 'HEAD')).toBe(head);
    expect(readFileSync(path.join(scratch, 'file.txt'), 'utf8')).toBe('issue\n');
    expect(existsSync(sh(scratch, 'rev-parse', '--git-path', 'MERGE_HEAD'))).toBe(false);
    expect((await run(git.removeWorktree(scratch, false))).kind).toBe('ok');
    expect(existsSync(scratch)).toBe(false);
  });

  it('[ADSM-02] a clean merge that git holds without a commit is aborted too (valid)', async () => {
    sh(main, 'checkout', '-q', '-b', 'issue-2', 'main~1');
    writeFileSync(path.join(main, 'other.txt'), 'issue other\n');
    sh(main, 'commit', '-q', '-am', 'other');
    sh(main, 'push', '-q', 'origin', 'issue-2');
    sh(main, 'checkout', '-q', 'main');
    const scratch = await scratchOf('scratch-clean', false, 'issue-2');
    expect(sh(scratch, 'status', '--porcelain')).toBe('M  file.txt');
    const merge = await record(scratch);
    expect(await ended(scratch, merge)).toMatchObject({ kind: 'aborted' });
    expect(sh(scratch, 'status', '--porcelain')).toBe('');
    expect(readFileSync(path.join(scratch, 'file.txt'), 'utf8')).toBe('one\n');
  });

  it('[ADSM-03] a conflict that the model resolved, a file that it edited and a file that it added keep the merge and the work (invalid)', async () => {
    const edits: readonly (readonly [string, (folder: string) => void])[] = [
      [
        'resolved',
        (folder) => {
          writeFileSync(path.join(folder, 'file.txt'), 'resolved\n');
        },
      ],
      [
        'edited',
        (folder) => {
          writeFileSync(path.join(folder, 'file.txt'), '<<<<<<< edited by hand\n');
        },
      ],
      [
        'added',
        (folder) => {
          writeFileSync(path.join(folder, 'note.txt'), 'measure\n');
        },
      ],
    ];
    for (const [name, edit] of edits) {
      const scratch = await scratchOf(`scratch-${name}`, true);
      const merge = await record(scratch);
      edit(scratch);
      const out = await ended(scratch, merge);
      expect(out, name).toStrictEqual({
        kind: 'kept',
        reason: `a file of ${scratch} is not as the merge of the runner left it`,
      });
      expect(existsSync(sh(scratch, 'rev-parse', '--git-path', 'MERGE_HEAD')), name).toBe(true);
    }
    const kept = path.join(root, 'scratch-resolved', 'file.txt');
    expect(readFileSync(kept, 'utf8')).toBe('resolved\n');
  });

  it('[ADSM-04] a merge that the model committed itself is over, so the runner aborts nothing and the commit of the model stays (invalid)', async () => {
    const committed = await scratchOf('scratch-committed', true);
    const merge = await record(committed);
    writeFileSync(path.join(committed, 'file.txt'), 'both\n');
    sh(committed, 'add', 'file.txt');
    sh(committed, 'commit', '-m', 'resolved and committed');
    expect(await ended(committed, merge)).toStrictEqual({ kind: 'none' });
    expect(sh(committed, 'log', '-1', '--format=%s')).toBe('resolved and committed');
  });

  it('[ADSM-05] a scratch with no merge in progress needs no abort and stays as it was (valid)', async () => {
    const folder = path.join(root, 'scratch-plain');
    sh(main, 'worktree', 'add', '--detach', folder, 'origin/issue-1');
    writeFileSync(path.join(folder, 'note.txt'), 'measure\n');
    const fake: ScratchMerge = {
      head: sh(folder, 'rev-parse', 'HEAD'),
      mergeHead: 'c',
      fingerprint: 'f',
    };
    expect(await ended(folder, fake)).toStrictEqual({ kind: 'none' });
    expect(readFileSync(path.join(folder, 'note.txt'), 'utf8')).toBe('measure\n');
  });
});
