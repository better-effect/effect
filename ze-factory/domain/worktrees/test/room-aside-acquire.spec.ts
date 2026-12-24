import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { asideStampNameOf, asideStampOf } from '../src/room-aside.ts';
import { roomPathOf } from '../src/room.ts';
import { acquireRoom, slotRoomPathOf } from '../src/room-reuse.ts';
import type { RoomAcquired, RoomAsk } from '../src/room-reuse.ts';
import { inScratchPlace, issueOfScratch } from '../src/scratch-prune.ts';
import type { RunStanding } from '../src/standing.ts';
import { scratchRootOf } from '../src/worktree-plan.ts';

const MAIN = 'a'.repeat(40);
const SLOT_ROOM = slotRoomPathOf('/main', '.worktrees', 'hd-worker-1');
const RUN = 'octo/mbp/hd-worker-1@20261224T080000Z';
const OLD_RUN = 'octo/mbp/hd-worker-1@20261224T050000Z';
const RUN_ROOM = roomPathOf('/main', '.worktrees', RUN);
const INSTANCE = 'inst-a';
const NOW = Date.UTC(2026, 11, 24, 8, 0, 5);
const TO = `${scratchRootOf('/main', '.worktrees', OLD_RUN)}/${asideStampNameOf(asideStampOf(NOW))}`;

function gitOf(seed: GitSeed = {}): FakeGit {
  return fakeGit({
    remote: { 'origin/main': MAIN },
    worktrees: [{ path: SLOT_ROOM, head: MAIN, branch: undefined }],
    marks: { [SLOT_ROOM]: OLD_RUN },
    instances: { [SLOT_ROOM]: INSTANCE },
    statuses: { [SLOT_ROOM]: ['A  packages/lint/test/zz-probe-mapping.spec.ts'] },
    ...seed,
  });
}

function askOf(standing: RunStanding | undefined, own: RunStanding = 'unknown'): RoomAsk {
  const base: RoomAsk = {
    runID: RUN,
    instance: INSTANCE,
    path: SLOT_ROOM,
    fallback: RUN_ROOM,
    built: [],
    files: memoryFolder(),
    prepare: undefined,
  };
  if (standing === undefined) return base;
  return {
    ...base,
    aside: {
      scope: {
        owner: 'octo/mbp/',
        instance: INSTANCE,
        standing: (runID) =>
          op('test-standing')(async () =>
            Promise.resolve<RunStanding>(runID === OLD_RUN ? standing : own),
          ),
      },
      toOf: (runID) =>
        `${scratchRootOf('/main', '.worktrees', runID)}/${asideStampNameOf(asideStampOf(NOW))}`,
    },
  };
}

async function acquired(
  git: FakeGit,
  standing: RunStanding | undefined,
  own: RunStanding = 'unknown',
): Promise<RoomAcquired> {
  return valueOf(await run(acquireRoom(git, serialLock(), askOf(standing, own))));
}

const moves = (git: FakeGit): readonly unknown[] =>
  git.calls.filter((call) => call.method === 'moveWorktree').map((call) => call.args);

const removes = (git: FakeGit): number =>
  git.calls.filter((call) => call.method === 'removeWorktree').length;

async function listed(git: FakeGit): Promise<readonly string[]> {
  return valueOf(await run(git.worktrees())).map((tree) => tree.path);
}

function pathOf(got: RoomAcquired): string {
  return got.kind === 'ready' ? got.path : got.kind;
}

describe('room set aside at acquire: unit tests generated from this BDD description: Given a slot room that an ended run of this runner left with changes before the run end set aside existed, When the next order of the slot acquires its room, Then the old room is moved with git worktree move under the run folder of the run that left it with a name made from a time stamp of the clock that the scratch cleanup reads, a clean room is made at the slot path and the move is named, and a room of a run with no ended file and no slot moves the same way when the state shows the slot of the acquiring run, while a room of a live run, of a run not known to have ended when the state does not show the acquiring run, of another runner or login, a room where a process works or an operation runs, a failed move and a failed clean room fall back to a room of the run and lose nothing, and an acquire with no set aside ask keeps the old fallback (ADRL-01 to ADRL-09)', () => {
  it('[ADRL-01] a dirty slot room of an ended run moves aside, keeps its mark, and a clean room of the new run is made at the slot path (valid)', async () => {
    const git = gitOf();
    const got = await acquired(git, 'ended');
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made', kept: [] });
    expect(got.kind === 'ready' ? got.aside : undefined).toStrictEqual({ from: SLOT_ROOM, to: TO });
    expect(moves(git)).toStrictEqual([[SLOT_ROOM, TO]]);
    expect(removes(git)).toBe(0);
    expect((await listed(git)).toSorted()).toStrictEqual([SLOT_ROOM, TO].toSorted());
    expect(valueOf(await run(git.readWorktreeMark(TO)))).toBe(OLD_RUN);
    expect(valueOf(await run(git.readWorktreeMark(SLOT_ROOM)))).toBe(RUN);
  });

  it('[ADRL-02] the stamp name is digits of the clock in UTC and the scratch cleanup reads it as a scratch in the place of a run (valid)', () => {
    expect(asideStampOf(NOW)).toBe('20261224080005');
    expect(asideStampNameOf('20261224080005')).toBe('left-room-20261224080005-scratch');
    expect(issueOfScratch(asideStampNameOf(asideStampOf(NOW)))).toBe('20261224080005');
    expect(inScratchPlace({ root: '/main/.worktrees', legacyRoot: '/main/.git' }, TO)).toBe(true);
  });

  it('[ADRL-03] a room of a live run, of a run not known to have ended, or of another runner is kept and the order gets a room of its run (invalid)', async () => {
    const live = gitOf();
    expect(pathOf(await acquired(live, 'live'))).toBe(RUN_ROOM);
    const unknown = gitOf();
    expect(pathOf(await acquired(unknown, 'unknown'))).toBe(RUN_ROOM);
    const other = gitOf({ instances: { [SLOT_ROOM]: 'inst-b' } });
    const got = await acquired(other, 'ended');
    expect(pathOf(got)).toBe(RUN_ROOM);
    expect(got.kind === 'ready' ? got.aside : 'none').toBeUndefined();
    for (const git of [live, unknown, other]) {
      expect(moves(git)).toStrictEqual([]);
      expect(await listed(git)).toContain(SLOT_ROOM);
    }
  });

  it('[ADRL-04] a room where a process works or an operation runs is kept, named, and the order gets a room of its run (invalid)', async () => {
    const busy = gitOf({ processes: { [SLOT_ROOM]: [{ pid: 7, command: 'node probe.ts' }] } });
    const got = await acquired(busy, 'ended');
    expect(pathOf(got)).toBe(RUN_ROOM);
    expect(got.kind === 'ready' ? got.kept[0]?.reason : '').toContain('process 7');
    const merging = gitOf({ operations: { [SLOT_ROOM]: 'MERGE_HEAD' } });
    expect(pathOf(await acquired(merging, 'ended'))).toBe(RUN_ROOM);
    expect([...moves(busy), ...moves(merging)]).toStrictEqual([]);
  });

  it('[ADRL-05] a move that git refuses keeps the room where it was with every change and the order gets a room of its run (exceptional)', async () => {
    const git = gitOf();
    git.failNext('moveWorktree', 'fatal: failed to move');
    const got = await acquired(git, 'ended');
    expect(pathOf(got)).toBe(RUN_ROOM);
    expect(got.kind === 'ready' ? got.aside : 'none').toBeUndefined();
    expect(got.kind === 'ready' ? got.kept[0]?.reason : '').toContain('failed to move');
    expect(await listed(git)).toContain(SLOT_ROOM);
    expect(valueOf(await run(git.readWorktreeMark(SLOT_ROOM)))).toBe(OLD_RUN);
    expect(removes(git)).toBe(0);
  });

  it('[ADRL-06] a clean room that cannot be made at the slot path after the move falls back to a room of the run and still names the move (exceptional)', async () => {
    const git = gitOf();
    git.failNext('addWorktree', 'fatal: cannot add');
    const got = await acquired(git, 'ended');
    expect(pathOf(got)).toBe(RUN_ROOM);
    expect(got.kind === 'ready' ? got.aside : undefined).toStrictEqual({ from: SLOT_ROOM, to: TO });
    expect(got.kind === 'ready' ? got.kept[0]?.reason : '').toContain('cannot add');
    expect(await listed(git)).toContain(TO);
  });

  it('[ADRL-08] a dirty slot room of a run with no ended file and no slot moves aside when the state shows the slot of the acquiring run, as after a runner that was killed (valid, regression)', async () => {
    const git = gitOf();
    const got = await acquired(git, 'unknown', 'live');
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made', kept: [] });
    expect(got.kind === 'ready' ? got.aside : undefined).toStrictEqual({ from: SLOT_ROOM, to: TO });
    expect(moves(git)).toStrictEqual([[SLOT_ROOM, TO]]);
    expect(removes(git)).toBe(0);
    expect(valueOf(await run(git.readWorktreeMark(TO)))).toBe(OLD_RUN);
  });

  it('[ADRL-09] a room of a run with no ended file stays when its run holds a slot, when its mark names another login, another runner or no instance, and when a process works in it (invalid)', async () => {
    const live = gitOf();
    const login = gitOf({ marks: { [SLOT_ROOM]: 'mona/mbp/hd-worker-1@20261224T050000Z' } });
    const runner = gitOf({ instances: { [SLOT_ROOM]: 'inst-b' } });
    const old = gitOf({ instances: {} });
    const busy = gitOf({ processes: { [SLOT_ROOM]: [{ pid: 7, command: 'node probe.ts' }] } });
    expect(pathOf(await acquired(live, 'live', 'live'))).toBe(RUN_ROOM);
    for (const git of [login, runner, old, busy]) {
      expect(pathOf(await acquired(git, 'unknown', 'live'))).toBe(RUN_ROOM);
    }
    for (const git of [live, login, runner, old, busy]) {
      expect(moves(git)).toStrictEqual([]);
      expect(await listed(git)).toContain(SLOT_ROOM);
    }
  });

  it('[ADRL-07] an acquire with no set aside ask keeps the old fallback and moves nothing (valid)', async () => {
    const git = gitOf();
    const got = await acquired(git, undefined);
    expect(pathOf(got)).toBe(RUN_ROOM);
    expect(moves(git)).toStrictEqual([]);
  });
});
