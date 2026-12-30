import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { FAKE_SHA, fakeGit, rawLine } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import type { LeftoverScope } from '../src/leftover.ts';
import { pruneScratches } from '../src/scratch-prune.ts';
import type { ScratchPruneEnd, ScratchPruneInput } from '../src/scratch-prune.ts';
import type { RunStanding } from '../src/standing.ts';

const MAIN = '/main';
const ROOT = `${MAIN}/.worktrees`;
const LEGACY_ROOT = `${MAIN}/.git/ai-sdlc-scratchpad`;
const OWNER = 'octo/mbp/';
const INSTANCE = 'inst-a';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const FOREIGN_RUN = 'someone/other/other-worker-1@20261221T100000Z';
const HEAD = 'a'.repeat(40);
const RUN_FOLDER = `${ROOT}/scratch/${RUN.replaceAll('/', '-')}`;
const SCRATCH = `${RUN_FOLDER}/red-12-scratch`;
const LEGACY = `${ROOT}/plan-2-scratch-2`;
const OLDEST = `${LEGACY_ROOT}/octo/mbp/mbp-worker-1@20261219T072507Z/scratch-worktrees/plan-review-3060-scratch`;

function standing(of: Readonly<Record<string, RunStanding>> = {}, fallback: RunStanding = 'ended') {
  return (runID: string): Op<RunStanding> =>
    op('standing')(async () => Promise.resolve<RunStanding>(of[runID] ?? fallback));
}

function scopeOf(patch: Partial<LeftoverScope> = {}): LeftoverScope {
  return { owner: OWNER, instance: INSTANCE, standing: standing(), lock: serialLock(), ...patch };
}

function world(
  patch: Parameters<typeof fakeGit>[0] = {},
  paths: readonly string[] = [SCRATCH],
): ReturnType<typeof fakeGit> {
  return fakeGit({
    worktrees: [
      { path: MAIN, head: HEAD, branch: 'main' },
      ...paths.map((path) => ({ path, head: HEAD, branch: undefined })),
      { path: `${ROOT}/red-12`, head: HEAD, branch: 'issue-12' },
    ],
    marks: Object.fromEntries(paths.map((path) => [path, RUN])),
    instances: Object.fromEntries(paths.map((path) => [path, INSTANCE])),
    ...patch,
  });
}

interface Saves {
  readonly asked: { readonly runID: string; readonly name: string }[];
  readonly input: ScratchPruneInput;
}

function inputOf(result: string | null = '/runs/saved.patch', keep: string[] = []): Saves {
  const asked: { runID: string; name: string }[] = [];
  return {
    asked,
    input: {
      root: ROOT,
      keep: new Set(keep),
      legacyRoot: LEGACY_ROOT,
      sinkOf: (runID) => ({
        fileOf: (name) => async () => {
          asked.push({ runID, name });
          return Promise.resolve(ok(result ?? undefined));
        },
        seal: () => async () => Promise.resolve(ok(true)),
        discard: () => async () => Promise.resolve(ok(undefined)),
      }),
    },
  };
}

function removes(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

async function pruned(
  git: ReturnType<typeof fakeGit>,
  saves: Saves,
  scope: LeftoverScope = scopeOf(),
): Promise<readonly ScratchPruneEnd[]> {
  return valueOf(await run(pruneScratches(git, scope, saves.input)));
}

describe('scratch prune at start: unit tests generated from this BDD description: Given the detached scratch worktrees of earlier runs in the scratch folder of the worktrees folder, directly in the worktrees folder or in the old scratch folder of a run, When the runner prunes at start, Then a scratch worktree whose mark names a run of this machine and login, whose instance is this runner, whose run has ended and in which no process works is removed with a plain remove when it holds nothing, and when it holds only changes the changes are saved as a patch first, read back and only then the worktree is removed with force, and any ignored work file, any commit that is not pushed, a failed check or a patch that is not saved keeps it with a reason, and a worktree of another runner, another owner, a live run, a branch or a room is never touched., and the cheap checks come first: a scratch with commits that are not pushed is decided with no process scan, no status and no ignored list, a scratch that holds changes or nothing is scanned for processes before it is saved or removed, and a clean scratch is removed with the plain remove under the light lock, with the checks outside the lock (ADSP-14 to ADSP-16)', () => {
  it('[ADSP-01] a clean owned scratch of an ended run is removed with a plain remove and no patch is asked (valid)', async () => {
    const git = world();
    const saves = inputOf();
    expect(await pruned(git, saves)).toStrictEqual([
      {
        kind: 'removed',
        path: SCRATCH,
        name: 'red-12-scratch',
        why: 'it holds no commit and no change of its own',
        patch: undefined,
        base: undefined,
      },
    ]);
    expect(removes(git)).toStrictEqual([[SCRATCH, false]]);
    expect(saves.asked).toStrictEqual([]);
  });

  it('[ADSP-02] a scratch with a changed file is saved as a patch for the run of its mark and then removed with force (valid)', async () => {
    const git = world({ statuses: { [SCRATCH]: ['?? x.txt'] } });
    const saves = inputOf();
    expect(await pruned(git, saves)).toStrictEqual([
      {
        kind: 'removed',
        path: SCRATCH,
        name: 'red-12-scratch',
        why: 'its changes are saved in /runs/saved.patch',
        patch: '/runs/saved.patch',
        base: FAKE_SHA,
      },
    ]);
    expect(saves.asked).toStrictEqual([{ runID: RUN, name: 'red-12-scratch' }]);
    expect(removes(git)).toStrictEqual([[SCRATCH, true]]);
    const order = git.calls.map((call) => call.method);
    expect(order.indexOf('stageCopy')).toBeLessThan(order.indexOf('writePatch'));
    expect(order.indexOf('checkPatchApplied')).toBeLessThan(order.indexOf('removeWorktree'));
  });

  it('[ADSP-03] the three places of scratch worktrees are pruned, and a path outside them, a deeper path, a room, a branch worktree and a name that is no scratch stay (valid, invalid)', async () => {
    const deeper = `${RUN_FOLDER}/deeper/red-12-scratch`;
    const outside = '/elsewhere/.worktrees/red-12-scratch';
    const room = `${RUN_FOLDER}/room`;
    const plain = `${ROOT}/red-13`;
    const wrongLegacy = `${LEGACY_ROOT}/octo/mbp/run/other-folder/plan-4-scratch`;
    const toppled = `${ROOT}/scratch/red-12-scratch`;
    const stays = [deeper, outside, room, plain, wrongLegacy, toppled];
    const git = world({}, [SCRATCH, LEGACY, OLDEST, ...stays]);
    const ends = await pruned(git, inputOf());
    expect(ends.map((end) => end.path)).toStrictEqual([SCRATCH, LEGACY, OLDEST]);
    expect(removes(git)).toStrictEqual([
      [SCRATCH, false],
      [LEGACY, false],
      [OLDEST, false],
    ]);
  });

  it('[ADSP-04] a scratch of a live or unknown run, of another instance, of another owner, with no mark, on a branch, with a process or in the keep set is not touched and not reported (invalid)', async () => {
    const cases: readonly {
      readonly scope: LeftoverScope;
      readonly git: Parameters<typeof fakeGit>[0];
      readonly keep?: string[];
    }[] = [
      { scope: scopeOf({ standing: standing({}, 'live') }), git: {} },
      { scope: scopeOf({ standing: standing({}, 'unknown') }), git: {} },
      { scope: scopeOf({ instance: 'inst-b' }), git: {} },
      { scope: scopeOf({ owner: 'other/box/' }), git: {} },
      { scope: scopeOf(), git: { marks: {} } },
      { scope: scopeOf(), git: { marks: { [SCRATCH]: FOREIGN_RUN } } },
      { scope: scopeOf(), git: { instances: {} } },
      {
        scope: scopeOf(),
        git: { worktrees: [{ path: SCRATCH, head: HEAD, branch: 'topic' }] },
      },
      {
        scope: scopeOf(),
        git: { processes: { [SCRATCH]: [{ pid: 7, command: 'node server.js' }] } },
      },
      { scope: scopeOf(), git: {}, keep: [SCRATCH] },
    ];
    for (const item of cases) {
      const git = world({ statuses: { [SCRATCH]: ['?? x.txt'] }, ...item.git });
      const saves = inputOf('/runs/saved.patch', item.keep);
      expect(await pruned(git, saves, item.scope)).toStrictEqual([]);
      expect(removes(git)).toStrictEqual([]);
      expect(saves.asked).toStrictEqual([]);
    }
  });

  it('[ADSP-05] an ignored work file or a commit that is not pushed keeps the scratch with a reason, and nothing is saved or removed (invalid)', async () => {
    const cases = [
      {
        git: { ignored: { [SCRATCH]: ['ai-plans/note.md'] }, statuses: { [SCRATCH]: ['?? x'] } },
        reason: '1 ignored files',
        outcome: 'kept-dirty',
      },
      {
        git: { ranges: { [`${SCRATCH} origin/main..HEAD`]: 2 } },
        reason: 'commits are not pushed',
        outcome: 'kept-unpushed',
      },
    ];
    for (const item of cases) {
      const git = world(item.git);
      const saves = inputOf();
      expect(await pruned(git, saves)).toStrictEqual([
        {
          kind: 'kept',
          path: SCRATCH,
          name: 'red-12-scratch',
          reason: item.reason,
          outcome: item.outcome,
        },
      ]);
      expect(removes(git)).toStrictEqual([]);
      expect(saves.asked).toStrictEqual([]);
    }
  });

  it('[ADSP-06] build folders in the ignored list do not count as work (valid)', async () => {
    const git = world({ ignored: { [SCRATCH]: ['node_modules/', '.nx/', 'dist/'] } });
    const ends = await pruned(git, inputOf());
    expect(ends.map((end) => end.kind)).toStrictEqual(['removed']);
    expect(removes(git)).toStrictEqual([[SCRATCH, false]]);
  });

  it('[ADSP-07] a patch that is not saved, an empty patch, a staging or a diff that fails keeps the scratch and forces nothing (exceptional)', async () => {
    const dirty = { statuses: { [SCRATCH]: ['?? x.txt'] } };
    const unsaved = world(dirty);
    expect(await pruned(unsaved, inputOf(null))).toStrictEqual([
      {
        kind: 'kept',
        path: SCRATCH,
        name: 'red-12-scratch',
        reason: `no place for the patch of ${SCRATCH} is known`,
        outcome: 'kept-dirty',
      },
    ]);
    expect(removes(unsaved)).toStrictEqual([]);
    const empty = world({ ...dirty, rawCached: '' });
    expect((await pruned(empty, inputOf())).map((end) => end.kind)).toStrictEqual(['kept']);
    expect(removes(empty)).toStrictEqual([]);
    for (const method of [
      'stageCopy',
      'diffCachedRaw',
      'writePatch',
      'checkPatchApplied',
      'placePatch',
    ] as const) {
      const git = world(dirty);
      git.failNext(method, 'broken');
      const saves = inputOf();
      expect((await pruned(git, saves)).map((end) => end.kind)).toStrictEqual(['kept']);
      expect(removes(git)).toStrictEqual([]);
      expect(saves.asked.length > 0).toBe(
        method === 'writePatch' || method === 'checkPatchApplied' || method === 'placePatch',
      );
    }
  });

  it('[ADSP-08] a remote read, a work inspection or a worktree list that fails keeps the scratch or prunes nothing (exceptional)', async () => {
    const remote = world();
    remote.failNext('remoteHead', 'network down');
    expect(await pruned(remote, inputOf())).toStrictEqual([
      {
        kind: 'kept',
        path: SCRATCH,
        name: 'red-12-scratch',
        reason: 'the remote branch could not be read',
        outcome: 'kept-unread',
      },
    ]);
    const inspect = world();
    inspect.failNext('status', 'index broken');
    expect(await pruned(inspect, inputOf())).toStrictEqual([
      {
        kind: 'kept',
        path: SCRATCH,
        name: 'red-12-scratch',
        reason: 'it could not be inspected',
        outcome: 'kept-unread',
      },
    ]);
    const listing = world();
    listing.failNext('worktrees', 'fatal: no repository');
    expect(await pruned(listing, inputOf())).toStrictEqual([]);
    expect(removes(remote).concat(removes(inspect), removes(listing))).toStrictEqual([]);
  });

  it('[ADSP-09] a plain removal that fails after the checks keeps the scratch for the next start (exceptional)', async () => {
    const git = world();
    git.failNext('removeWorktree', 'locked');
    expect(await pruned(git, inputOf())).toStrictEqual([]);
    expect(removes(git)).toStrictEqual([[SCRATCH, false]]);
  });

  it('[ADSP-10] a scratch with a rebase, merge, am, cherry-pick or bisect in progress stays with a reason, clean or not, and nothing is written or removed (invalid)', async () => {
    for (const statuses of [{}, { [SCRATCH]: ['?? x.txt'] }]) {
      for (const operation of ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'BISECT_LOG']) {
        const git = world({ statuses, operations: { [SCRATCH]: operation } });
        const saves = inputOf();
        expect(await pruned(git, saves)).toStrictEqual([
          {
            kind: 'kept',
            path: SCRATCH,
            name: 'red-12-scratch',
            reason: `an operation is in progress in it (${operation})`,
            outcome: 'kept-dirty',
          },
        ]);
        expect(removes(git)).toStrictEqual([]);
        expect(saves.asked).toStrictEqual([]);
      }
    }
  });

  it('[ADSP-11] a scratch that holds a nested repository stays with a reason and is never forced (invalid)', async () => {
    const git = world({
      statuses: { [SCRATCH]: ['?? nested/'] },
      rawCached: rawLine({ path: 'nested', status: 'A', oldMode: '000000', newMode: '160000' }),
    });
    const saves = inputOf();
    expect(await pruned(git, saves)).toStrictEqual([
      {
        kind: 'kept',
        path: SCRATCH,
        name: 'red-12-scratch',
        reason: `${SCRATCH} holds a nested repository or worktree that a patch cannot hold`,
        outcome: 'kept-dirty',
      },
    ]);
    expect(removes(git)).toStrictEqual([]);
    expect(saves.asked).toStrictEqual([]);
  });

  it('[ADSP-12] an operation state that cannot be read keeps the scratch with a reason (exceptional)', async () => {
    const git = world();
    git.failNext('operationIn', 'fatal: not a git repository');
    expect(await pruned(git, inputOf())).toStrictEqual([
      {
        kind: 'kept',
        path: SCRATCH,
        name: 'red-12-scratch',
        reason: 'its operation state cannot be read: fatal: not a git repository',
        outcome: 'kept-dirty',
      },
    ]);
    expect(removes(git)).toStrictEqual([]);
  });

  it('[ADSP-13] a clean scratch whose only content is a nested .git path stays, with no removal at all, and a failed search keeps it too (invalid, exceptional)', async () => {
    const nested = world({ nested: { [SCRATCH]: ['inner/.GIT'] } });
    expect(await pruned(nested, inputOf())).toStrictEqual([]);
    expect(removes(nested)).toStrictEqual([]);
    const failing = world();
    failing.failNext('nestedGitPaths', 'broken');
    expect(await pruned(failing, inputOf())).toStrictEqual([]);
    expect(removes(failing)).toStrictEqual([]);
  });

  it('[ADSP-14] a scratch with commits that are not pushed is kept after the head and the counts: no process scan, no status, no ignored list (valid)', async () => {
    const git = world({ ranges: { [`${SCRATCH} origin/main..HEAD`]: 2 } });
    const ends = await pruned(git, inputOf());
    expect(ends.map((end) => end.kind)).toStrictEqual(['kept']);
    const methods = git.calls.map((call) => call.method);
    for (const slow of ['processesIn', 'status', 'ignored']) expect(methods).not.toContain(slow);
  });

  it('[ADSP-15] a scratch with changes and a process in it is neither saved nor removed, and one with no process is saved first (invalid)', async () => {
    const busy = world({
      statuses: { [SCRATCH]: ['?? x.txt'] },
      processes: { [SCRATCH]: [{ pid: 9, command: 'node build.js' }] },
    });
    const saves = inputOf();
    expect(await pruned(busy, saves)).toStrictEqual([]);
    expect(saves.asked).toStrictEqual([]);
    expect(removes(busy)).toStrictEqual([]);
    const free = world({ statuses: { [SCRATCH]: ['?? x.txt'] } });
    const again = inputOf();
    expect((await pruned(free, again)).map((end) => end.kind)).toStrictEqual(['removed']);
    expect(again.asked).toHaveLength(1);
  });

  it('[ADSP-16] a clean scratch under the light lock is checked outside the lock and removed with the plain remove inside it (valid)', async () => {
    const git = world();
    const inside: string[] = [];
    const lock = {
      run: <A, E>(work: Op<A, E>): Op<A, E> =>
        op<{ errors: E }>('watched-lock')(async (ctx) => {
          const from = git.calls.length;
          try {
            return await ctx.use(work);
          } finally {
            inside.push(...git.calls.slice(from).map((call) => call.method));
          }
        }),
    };
    const ends = await pruned(git, inputOf(), scopeOf({ lock, lockLight: true }));
    expect(ends.map((end) => end.kind)).toStrictEqual(['removed']);
    expect(removes(git)).toStrictEqual([[SCRATCH, false]]);
    for (const slow of ['processesIn', 'status', 'ignored']) expect(inside).not.toContain(slow);
    expect(inside).toContain('removeWorktree');
  });

  it('[ADSP-17] a scratch with changes that is still young keeps its changes with an outcome of its own, and a clean young one goes (valid)', async () => {
    const git = world({ statuses: { [SCRATCH]: ['?? m.txt'] } });
    const saves = inputOf();
    const young = { ...saves.input, keepChanges: new Set([SCRATCH]) };
    const ends = await pruned(git, { ...saves, input: young });
    expect(ends).toMatchObject([{ kind: 'kept', outcome: 'kept-changes' }]);
    expect(saves.asked).toStrictEqual([]);
    expect(removes(git)).toStrictEqual([]);
    const clean = world();
    expect((await pruned(clean, { ...saves, input: young })).map((end) => end.kind)).toStrictEqual([
      'removed',
    ]);
  });

  it('[ADSP-18] the process scan of the pass saves the first scan of a clean scratch, and a process that started after it still keeps the worktree (invalid)', async () => {
    const worked = (): boolean => false;
    const quiet = world();
    await pruned(quiet, { ...inputOf(), input: { ...inputOf().input, worked } });
    expect(quiet.calls.filter((call) => call.method === 'processesIn')).toHaveLength(1);
    expect(removes(quiet)).toHaveLength(1);
    for (const statuses of [{}, { [SCRATCH]: ['?? m.txt'] }]) {
      const busy = world({ statuses, processes: { [SCRATCH]: [{ pid: 9, command: 'vim x' }] } });
      await pruned(busy, { ...inputOf(), input: { ...inputOf().input, worked } });
      expect(removes(busy)).toStrictEqual([]);
    }
  });
});
