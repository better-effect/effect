import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import type { LeftoverScope } from '../src/leftover.ts';
import { roomPathOf } from '../src/room.ts';
import { pruneRooms } from '../src/room-prune.ts';
import type { RunStanding } from '../src/standing.ts';

const MAIN = '/main';
const FOLDER = '.worktrees';
const ROOT = `${MAIN}/${FOLDER}`;
const OWNER = 'octo/mbp/';
const INSTANCE = 'inst-a';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const RUN_2 = 'octo/mbp/mbp-worker-2@20261221T110000Z';
const FOREIGN_RUN = 'someone/other/other-worker-1@20261221T100000Z';
const HEAD = 'a'.repeat(40);
const ROOM = roomPathOf(MAIN, FOLDER, RUN);
const ROOM_2 = roomPathOf(MAIN, FOLDER, RUN_2);

function standing(of: Readonly<Record<string, RunStanding>> = {}, fallback: RunStanding = 'ended') {
  return (runID: string): Op<RunStanding> =>
    op('standing')(async () => Promise.resolve<RunStanding>(of[runID] ?? fallback));
}

function scopeOf(patch: Partial<LeftoverScope> = {}): LeftoverScope {
  return { owner: OWNER, instance: INSTANCE, standing: standing(), lock: serialLock(), ...patch };
}

function world(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({
    worktrees: [
      { path: MAIN, head: HEAD, branch: 'main' },
      { path: ROOM, head: HEAD, branch: undefined },
      { path: `${ROOT}/red-12`, head: HEAD, branch: 'issue-12' },
    ],
    marks: { [ROOM]: RUN },
    instances: { [ROOM]: INSTANCE },
    ...patch,
  });
}

function removes(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

describe('room prune at start: unit tests generated from this BDD description: Given the worktrees of the main clone with rooms under the scratch folder of the worktrees folder, When the runner prunes leftover rooms at start, Then a room is removed with a plain remove only when its mark names a run of this machine and login, its instance is this runner, the run has ended, no process works in it, it is clean, it holds no ignored work and no commit of its own, and a room of a live or unknown run, of another runner, of another owner, with a process, with changes, or with a failed check stays, while a worktree of an issue is never touched by this prune (ADRP-01), and the cheap checks come first: a room that is not owned or that holds a commit of its own is decided with no process scan, no status and no ignored list, and the process scan comes last, right before the removal (ADRP-08 to ADRP-09)', () => {
  it('[ADRP-01] an owned room of an ended run with no process, no change and no own commit is removed with a plain remove (valid)', async () => {
    const git = world();
    const pruned = valueOf(await run(pruneRooms(git, scopeOf(), { root: ROOT, keep: new Set() })));
    expect(pruned).toStrictEqual([
      { path: ROOM, name: 'room', why: 'it holds no commit and no change of its own' },
    ]);
    expect(removes(git)).toStrictEqual([[ROOM, false]]);
  });

  it('[ADRP-02] a room of a live or unknown run, of another instance, of another owner, or with no mark stays (invalid)', async () => {
    for (const patch of [
      { scope: scopeOf({ standing: standing({}, 'live') }), git: {} },
      { scope: scopeOf({ standing: standing({}, 'unknown') }), git: {} },
      { scope: scopeOf({ instance: 'inst-b' }), git: {} },
      { scope: scopeOf({ owner: 'other/box/' }), git: {} },
      { scope: scopeOf(), git: { marks: {} } },
      { scope: scopeOf(), git: { marks: { [ROOM]: FOREIGN_RUN } } },
    ]) {
      const git = world(patch.git);
      const pruned = valueOf(
        await run(pruneRooms(git, patch.scope, { root: ROOT, keep: new Set() })),
      );
      expect(pruned).toStrictEqual([]);
      expect(removes(git)).toStrictEqual([]);
    }
  });

  it('[ADRP-03] a room with a process, a changed path, ignored work or an own commit stays (invalid)', async () => {
    const stays = [
      { processes: { [ROOM]: [{ pid: 7, command: 'codex' }] } },
      { statuses: { [ROOM]: ['?? x'] } },
      { ignored: { [ROOM]: ['notes/agent.md'] } },
      { ranges: { [`${ROOM} origin/main..HEAD`]: 1 } },
    ];
    for (const patch of stays) {
      const git = world(patch);
      const pruned = valueOf(
        await run(pruneRooms(git, scopeOf(), { root: ROOT, keep: new Set() })),
      );
      expect(pruned).toStrictEqual([]);
      expect(removes(git)).toStrictEqual([]);
    }
  });

  it('[ADRP-04] a check that cannot be made keeps the room, and a room in the keep set is never looked at (exceptional)', async () => {
    const failing = world();
    failing.failNext('processesIn', 'lsof failed');
    expect(
      valueOf(await run(pruneRooms(failing, scopeOf(), { root: ROOT, keep: new Set() }))),
    ).toStrictEqual([]);
    expect(removes(failing)).toStrictEqual([]);
    const kept = world();
    expect(
      valueOf(await run(pruneRooms(kept, scopeOf(), { root: ROOT, keep: new Set([ROOM]) }))),
    ).toStrictEqual([]);
    expect(kept.calls.map((call) => call.method)).toStrictEqual(['worktrees']);
  });

  it('[ADRP-05] only paths of the form <root>/scratch/<run>/room count as rooms, and every owned ended room is pruned (valid, invalid)', async () => {
    const git = world({
      worktrees: [
        { path: ROOM, head: HEAD, branch: undefined },
        { path: ROOM_2, head: HEAD, branch: undefined },
        { path: `${ROOT}/scratch/x/room/deeper`, head: HEAD, branch: undefined },
        { path: `${ROOT}/scratch/room`, head: HEAD, branch: undefined },
        { path: `${ROOT}/scratch/x/other`, head: HEAD, branch: undefined },
        { path: '/elsewhere/scratch/x/room', head: HEAD, branch: undefined },
        { path: `${ROOT}/red-12`, head: HEAD, branch: 'issue-12' },
      ],
      marks: { [ROOM]: RUN, [ROOM_2]: RUN_2 },
      instances: { [ROOM]: INSTANCE, [ROOM_2]: INSTANCE },
    });
    const pruned = valueOf(await run(pruneRooms(git, scopeOf(), { root: ROOT, keep: new Set() })));
    expect(pruned.map((each) => each.path)).toStrictEqual([ROOM, ROOM_2]);
    expect(removes(git)).toStrictEqual([
      [ROOM, false],
      [ROOM_2, false],
    ]);
  });

  it('[ADRP-06] a worktree list that cannot be read prunes nothing (exceptional)', async () => {
    const git = world();
    git.failNext('worktrees', 'fatal: no repository');
    expect(
      valueOf(await run(pruneRooms(git, scopeOf(), { root: ROOT, keep: new Set() }))),
    ).toStrictEqual([]);
  });

  it('[ADRP-08] a room with an own commit is kept after the commit count alone: no process scan, no status, no ignored list (valid)', async () => {
    const git = world({ ranges: { [`${ROOM} origin/main..HEAD`]: 1 } });
    const pruned = valueOf(await run(pruneRooms(git, scopeOf(), { root: ROOT, keep: new Set() })));
    expect(pruned).toStrictEqual([]);
    const methods = git.calls.map((call) => call.method);
    for (const slow of ['processesIn', 'status', 'ignored']) expect(methods).not.toContain(slow);
  });

  it('[ADRP-09] a room that is not owned is decided with no process scan, and a clean owned room is scanned last before it is removed (invalid, valid)', async () => {
    const foreign = world({ marks: { [ROOM]: FOREIGN_RUN } });
    await run(pruneRooms(foreign, scopeOf(), { root: ROOT, keep: new Set() }));
    expect(foreign.calls.map((call) => call.method)).not.toContain('processesIn');
    const clean = world();
    await run(pruneRooms(clean, scopeOf(), { root: ROOT, keep: new Set() }));
    const order = clean.calls.map((call) => call.method);
    expect(order.filter((method) => method === 'processesIn')).toHaveLength(1);
    expect(order.indexOf('processesIn')).toBeGreaterThan(order.indexOf('status'));
    expect(order.indexOf('processesIn')).toBeLessThan(order.indexOf('removeWorktree'));
  });
});
