import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import type { PoolNote, TakeRoom } from '@better-effect/zf-worktrees';
import { attemptGit, serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed, ScriptedExec } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { scratchOf } from '../src/scratch-request.ts';
import type { ScratchContext, ScratchTarget } from '../src/scratch-request.ts';

const MERGED = 'd'.repeat(40);
const SCRATCH_ROOT = `/main/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const PATH = `${SCRATCH_ROOT}/red-review-12-scratch`;
const TARGET: ScratchTarget = {
  slot: 'mbp-worker-1',
  state: 'red-review',
  issue: 12,
  branch: 'issue-12',
  runId: SAMPLE_RUN,
  runDir: SAMPLE_RUN_DIR,
};
const BASE = 'issue-branch-merged-with-main';

interface Bed {
  readonly context: ScratchContext;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly files: MemoryFolder;
}

function bed(seed: GitSeed = {}): Bed {
  const files = memoryFolder();
  const controller = stopper();
  const exec = scriptedExec(
    {},
    {
      onCall: (input) => {
        if (input.args.join(' ') === 'run prepare') {
          files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
        }
      },
    },
  );
  const git = fakeGit({ remote: { 'issue-12': 'c'.repeat(40) }, ...seed });
  const context: ScratchContext = {
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: controller.signal,
  };
  return { context, git, exec, files };
}

const methods = (b: Bed): readonly string[] => b.git.calls.map((call) => call.method);

describe('scratch merged with main: unit tests generated from this BDD description: Given a review order with an issue branch on the remote, When a scratch worktree with the base issue-branch-merged-with-main is asked, Then the runner makes the merge commit in the object store first and stands a detached, clean worktree on it, with no merge in progress and no merge call in the worktree (ADSM-01), conflicts come from the merge and the tree is not installed (ADSM-02), a missing remote branch keeps the old failure and makes no commit (ADSM-03), a failing merge is a scratch failure that adds no worktree (ADSM-04), and the other bases make no merge commit (ADSM-05), and a head that git cannot read leaves the sha out of the record of the scratch (ADSM-06). Given a listed scratch at origin/main, When a session asks for one, Then a moved main gives a new one (ADSM-07), and the listed one stays for the runner, with no recorded sha and with an unreadable main (ADSM-08). Given a room pool, When a scratch is made, Then a ready room is used with no install (ADSM-09)', () => {
  it('[ADSM-01] a clean merge makes one commit, stands the detached worktree on it and calls no merge in the worktree (valid)', async () => {
    const b = bed({
      mergedCommits: { 'origin/issue-12|origin/main': { sha: MERGED, conflicts: [] } },
      heads: { [PATH]: MERGED },
    });
    const out = valueOf(await run(scratchOf(b.context, TARGET, BASE)));
    expect(b.git.calls.find((call) => call.method === 'mergedCommit')?.args).toStrictEqual([
      'origin/issue-12',
      'origin/main',
      'scratch merge of #12',
    ]);
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path: PATH, commitish: MERGED },
    ]);
    expect(methods(b)).not.toContain('merge');
    expect(out.info).toStrictEqual({
      path: PATH,
      base: BASE,
      conflicts: [],
      prepared: true,
      sha: MERGED,
    });
    expect(b.exec.calls.length).toBeGreaterThan(0);
  });

  it('[ADSM-02] a merge with conflicts lists the files, skips the install and still stands the worktree on the commit (valid)', async () => {
    const b = bed({
      mergedCommits: {
        'origin/issue-12|origin/main': { sha: MERGED, conflicts: ['a.ts', 'src/c.ts'] },
      },
    });
    const out = valueOf(await run(scratchOf(b.context, TARGET, BASE)));
    expect(out.info?.conflicts).toStrictEqual(['a.ts', 'src/c.ts']);
    expect(out.info?.prepared).toBe(false);
    expect(b.exec.calls).toHaveLength(0);
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path: PATH, commitish: MERGED },
    ]);
    expect(methods(b)).not.toContain('status');
  });

  it('[ADSM-03] no remote branch keeps the old failure and makes no commit (invalid)', async () => {
    const b = bed({ remote: {} });
    const out = valueOf(await run(scratchOf(b.context, TARGET, BASE)));
    expect(out.failed).toStrictEqual(['no remote branch issue-12']);
    expect(methods(b)).not.toContain('mergedCommit');
    expect(methods(b)).not.toContain('addWorktree');
  });

  it('[ADSM-04] a merge that fails is a scratch failure and no worktree is added (exceptional)', async () => {
    const b = bed();
    b.git.failNext('mergedCommit', 'fatal: refusing to merge unrelated histories');
    const out = valueOf(await run(scratchOf(b.context, TARGET, BASE)));
    expect(out.info).toBeUndefined();
    expect(out.failed[0]).toContain('the merge with main failed');
    expect(methods(b)).not.toContain('addWorktree');
    expect(b.files.texts.has(`${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`)).toBe(false);
  });

  it('[ADSM-05] the bases origin/main and issue-branch make no merge commit, and a second ask of the merged base reuses the worktree (valid)', async () => {
    const plain = bed();
    valueOf(await run(scratchOf(plain.context, TARGET, 'origin/main')));
    valueOf(await run(scratchOf(plain.context, { ...TARGET, issue: 13 }, 'issue-branch')));
    expect(methods(plain)).not.toContain('mergedCommit');
    const again = bed();
    valueOf(await run(scratchOf(again.context, TARGET, BASE)));
    valueOf(await run(scratchOf(again.context, TARGET, BASE)));
    expect(methods(again).filter((name) => name === 'mergedCommit')).toHaveLength(1);
    expect(methods(again).filter((name) => name === 'addWorktree')).toHaveLength(1);
  });

  it('[ADSM-06] a head that git cannot read leaves the sha out of the record and the scratch is still made (exceptional)', async () => {
    const seed = {
      mergedCommits: { 'origin/issue-12|origin/main': { sha: MERGED, conflicts: ['a.ts'] } },
    };
    const probe = bed(seed);
    valueOf(await run(scratchOf(probe.context, TARGET, BASE)));
    const heads = methods(probe).filter((name) => name === 'head').length;
    const b = bed(seed);
    let asked = 0;
    const git = {
      ...b.git,
      head: (cwd: string) => {
        asked += 1;
        if (asked === heads) b.git.failNext('head', 'fatal: cannot read HEAD');
        return b.git.head(cwd);
      },
    };
    const out = valueOf(await run(scratchOf({ ...b.context, git }, TARGET, BASE)));
    expect(out.failed).toStrictEqual([]);
    expect(out.info).toStrictEqual({
      path: PATH,
      base: BASE,
      conflicts: ['a.ts'],
      prepared: false,
    });
  });
  it('[ADSM-07] a scratch that a session asks for at origin/main is a new one when main moved, and the same one when main did not move (valid)', async () => {
    const asked = async (main: string) => {
      const b = bed({ remote: { 'origin/main': main, 'issue-12': MERGED }, heads: {} });
      const listed = { path: '/main/old', base: 'origin/main', conflicts: [], prepared: true };
      b.files.texts.set(
        `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`,
        `${JSON.stringify({ ...listed, sha: MERGED })}\n`,
      );
      return { b, out: valueOf(await run(scratchOf(b.context, TARGET, 'origin/main', true))) };
    };
    const moved = await asked('e'.repeat(40));
    expect(moved.out.info?.path).toBe(PATH);
    expect(methods(moved.b)).toContain('addWorktree');
    const same = await asked(MERGED);
    expect(same.out.info?.path).toBe('/main/old');
    expect(methods(same.b)).not.toContain('addWorktree');
  });

  it('[ADSM-08] a scratch of the runner itself, a record with no sha and a main that git cannot read keep the listed one (invalid, exceptional)', async () => {
    const kept = async (sha: object, main: object, current: boolean) => {
      const b = bed({ remote: { ...main, 'issue-12': MERGED } });
      const listed = { path: '/main/old', base: 'origin/main', conflicts: [], prepared: true };
      b.files.texts.set(
        `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`,
        `${JSON.stringify({ ...listed, ...sha })}\n`,
      );
      return valueOf(await run(scratchOf(b.context, TARGET, 'origin/main', current))).info?.path;
    };
    const main = { 'origin/main': 'e'.repeat(40) };
    expect(await kept({ sha: MERGED }, main, false)).toBe('/main/old');
    expect(await kept({}, main, true)).toBe('/main/old');
    expect(await kept({ sha: MERGED }, {}, true)).toBe('/main/old');
  });

  it('[ADSM-09] a scratch that gets a ready room of the pool adds no second worktree and runs no prepare command, and a pool with no room leaves the scratch as before (valid, invalid)', async () => {
    const room: PoolNote = {
      sha: 'e'.repeat(40),
      at: '2026-12-24T10:00:00.000Z',
      modules: 'm',
      projects: ['packages/schema'],
      steps: { 'build-lint': [], 'sync-website': [] },
    };
    for (const given of [room, undefined]) {
      const b = bed({ changed: ['packages/schema/src/a.ts'] });
      const takeRoom: TakeRoom = ({ add }) =>
        op('room-given')(async (ctx) => {
          if (given === undefined) return given;
          await ctx.use(attemptGit(b.git.addWorktree(add)));
          b.files.texts.set(`${add.path}/${HOOK_FILE}`, 'hook');
          return given;
        });
      const context: ScratchContext = { ...b.context, takeRoom };
      const out = valueOf(await run(scratchOf(context, TARGET, 'issue-branch')));
      expect(out.info).toMatchObject({ path: PATH, prepared: true });
      expect(methods(b).filter((name) => name === 'addWorktree')).toHaveLength(1);
      expect(b.exec.calls).toHaveLength(given === undefined ? 4 : 0);
    }
  });
});
