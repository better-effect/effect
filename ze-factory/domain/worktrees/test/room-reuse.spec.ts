import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { HOOK_FILE } from '../src/prepare.ts';
import { roomPathOf } from '../src/room.ts';
import {
  ROOM_PREPARED_FILE,
  acquireRoom,
  isSlotRoomPath,
  retireRooms,
  slotRoomPathOf,
} from '../src/room-reuse.ts';
import type { RoomAsk } from '../src/room-reuse.ts';

const MAIN_CLONE = '/main';
const ROOT = '/main/.worktrees';
const SLOT = 'hd-worker-1';
const RUN = 'octo/mbp/hd-worker-1@20261221T100000Z';
const OLD_RUN = 'octo/mbp/hd-worker-1@20261221T090000Z';
const INSTANCE = 'inst-a';
const SLOT_ROOM = slotRoomPathOf(MAIN_CLONE, '.worktrees', SLOT);
const RUN_ROOM = roomPathOf(MAIN_CLONE, '.worktrees', RUN);
const MAIN = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const HOOKED = { [`${SLOT_ROOM}/${HOOK_FILE}`]: 'hook', [`${RUN_ROOM}/${HOOK_FILE}`]: 'hook' };
const MARKER = `${SLOT_ROOM}/${ROOM_PREPARED_FILE}`;
const FIVE = 5;

function gitWith(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({
    remote: { 'origin/main': MAIN },
    heads: { [SLOT_ROOM]: MAIN, [RUN_ROOM]: MAIN },
    ...patch,
  });
}

function carriedGit(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return gitWith({
    worktrees: [{ path: SLOT_ROOM, head: MAIN, branch: undefined }],
    marks: { [SLOT_ROOM]: OLD_RUN },
    instances: { [SLOT_ROOM]: INSTANCE },
    ...patch,
  });
}

function askOf(
  files: ReturnType<typeof memoryFolder>,
  exec?: ReturnType<typeof scriptedExec>,
  signal = stopper().signal,
): RoomAsk {
  return {
    runID: RUN,
    instance: INSTANCE,
    path: SLOT_ROOM,
    fallback: RUN_ROOM,
    files,
    prepare:
      exec === undefined
        ? undefined
        : {
            exec,
            input: {
              mainClone: MAIN_CLONE,
              nxCacheFolder: '.nx/cache',
              runDir: '/main/.git/scratch/run',
              signal,
            },
          },
  };
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('room reuse: unit tests generated from this BDD description: Given a slot, the path of its room under the scratch folder of the slot, a fake git, a fake run folder and a scripted exec, When the runner acquires the room for an order and when the runner retires the rooms, Then a missing room is made and prepared once and carries a marker with the sha it was prepared at, a room of an earlier order of the same runner that is detached at the current origin/main, has no process, no changed path and no ignored work path is marked with the new run and used again with no new prepare, a room at an older main or with a change, a process or an ignored work path is removed with the plain remove and made again, a room that cannot be removed safely is kept and named and the order gets the room of its own run instead, a room of another runner is never touched, a failed prepare or a stop is reported and writes no marker, and the retire removes only the idle slot rooms of this runner and keeps and names the others (ADRU-20)', () => {
  it('[ADRU-01] the slot room path is the room folder under the scratch folder named after the slot, and only that shape is a slot room path (valid)', () => {
    expect(SLOT_ROOM).toBe('/main/.worktrees/scratch/slot-hd-worker-1/room');
    expect(isSlotRoomPath(ROOT, SLOT_ROOM)).toBe(true);
    expect(isSlotRoomPath(ROOT, RUN_ROOM)).toBe(false);
    expect(isSlotRoomPath(ROOT, '/main/.worktrees/scratch/slot-a/room/x')).toBe(false);
    expect(isSlotRoomPath(ROOT, '/main/.worktrees/scratch/slot-a/other')).toBe(false);
    expect(isSlotRoomPath(ROOT, '/main/.worktrees/red-12')).toBe(false);
  });

  it('[ADRU-02] a missing room is made at the slot path, prepared with the five commands and marked with the sha it was prepared at (valid)', async () => {
    const git = gitWith();
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'made',
      prepared: true,
      kept: [],
    });
    expect(exec.calls).toHaveLength(FIVE);
    expect(exec.calls.every((call) => call.cwd === SLOT_ROOM)).toBe(true);
    expect(files.texts.get(MARKER)).toBe(`${MAIN}\n`);
  });

  it('[ADRU-03] a room of an earlier order that is clean, detached at the current main and prepared is marked with the new run and used with no add and no prepare (valid)', async () => {
    const git = carriedGit();
    const files = memoryFolder({ ...HOOKED, [MARKER]: `${MAIN}\n` });
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'reused',
      prepared: true,
      kept: [],
    });
    expect(exec.calls).toHaveLength(0);
    expect(methods(git)).not.toContain('addWorktree');
    expect(methods(git)).not.toContain('removeWorktree');
    expect(git.calls.filter((call) => call.method === 'markWorktree')).toStrictEqual([
      { method: 'markWorktree', args: [SLOT_ROOM, RUN, INSTANCE] },
    ]);
  });

  it('[ADRU-04] a room that this run already holds is used again with no mark, no add and no prepare (valid)', async () => {
    const git = carriedGit({ marks: { [SLOT_ROOM]: RUN } });
    const files = memoryFolder({ ...HOOKED, [MARKER]: `${MAIN}\n` });
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'same-run', prepared: true });
    expect(exec.calls).toHaveLength(0);
    expect(methods(git)).not.toContain('markWorktree');
    expect(methods(git)).not.toContain('addWorktree');
  });

  it('[ADRU-05] a room at an older main is removed with the plain remove and made again at the slot path and prepared again (valid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
    });
    const files = memoryFolder({ ...HOOKED, [MARKER]: `${MOVED}\n` });
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'made',
      prepared: true,
      kept: [],
    });
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [SLOT_ROOM, false] },
    ]);
    expect(exec.calls).toHaveLength(FIVE);
    expect(files.texts.get(MARKER)).toBe(`${MAIN}\n`);
  });

  it('[ADRU-06] a room on a branch is not reused even when its head is main, it is removed and made again (invalid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MAIN, branch: 'issue-1' }],
    });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made', prepared: false });
    expect(methods(git)).toContain('removeWorktree');
  });

  it('[ADRU-07] a room with a changed path is kept, named, never forced, and the order gets the room of its own run (invalid)', async () => {
    const git = carriedGit({ statuses: { [SLOT_ROOM]: [' M AGENTS.md'] } });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: RUN_ROOM,
      how: 'made',
      prepared: false,
      kept: [{ path: SLOT_ROOM, reason: `the room ${SLOT_ROOM} holds 1 changed paths` }],
    });
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
  });

  it('[ADRU-08] a room with an ignored file outside the build folders is kept and is not reused, while an ignored build folder does not count (invalid)', async () => {
    const dirty = carriedGit({ ignored: { [SLOT_ROOM]: ['notes/todo.txt'] } });
    const files = memoryFolder({ ...HOOKED, [MARKER]: `${MAIN}\n` });
    const got = valueOf(await run(acquireRoom(dirty, serialLock(), askOf(files))));
    expect(got).toMatchObject({ kind: 'ready', path: RUN_ROOM, how: 'made' });
    expect(methods(dirty)).not.toContain('removeWorktree');
    const built = carriedGit({
      ignored: { [SLOT_ROOM]: ['node_modules/', 'packages/kernel/dist/', '.nx/cache/'] },
    });
    const again = valueOf(await run(acquireRoom(built, serialLock(), askOf(files))));
    expect(again).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused' });
  });

  it('[ADRU-09] a room where a process still works is kept and is not reused (invalid)', async () => {
    const git = carriedGit({
      processes: { [SLOT_ROOM]: [{ pid: 77, command: 'node serve.js' }] },
    });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({
      kind: 'ready',
      path: RUN_ROOM,
      kept: [
        {
          path: SLOT_ROOM,
          reason: `process 77 node serve.js still works in the room ${SLOT_ROOM}`,
        },
      ],
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRU-10] a room of another runner is never reused and never removed (invalid)', async () => {
    const git = carriedGit({ instances: { [SLOT_ROOM]: 'inst-b' } });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({
      kind: 'ready',
      path: RUN_ROOM,
      kept: [
        {
          path: SLOT_ROOM,
          reason: `the instance of the room ${SLOT_ROOM} is "inst-b", not this runner`,
        },
      ],
    });
    expect(methods(git)).not.toContain('removeWorktree');
    expect(git.calls.filter((call) => call.method === 'markWorktree')).toStrictEqual([
      { method: 'markWorktree', args: [RUN_ROOM, RUN, INSTANCE] },
    ]);
  });

  it('[ADRU-11] a clean room with no marker is used with no add and prepared in place, and the marker is written (valid)', async () => {
    const git = carriedGit();
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused', prepared: true });
    expect(exec.calls).toHaveLength(FIVE);
    expect(methods(git)).not.toContain('addWorktree');
    expect(files.texts.get(MARKER)).toBe(`${MAIN}\n`);
  });

  it('[ADRU-12] a marker with another sha than the head of the room does not count as prepared (invalid)', async () => {
    const git = carriedGit();
    const files = memoryFolder({ ...HOOKED, [MARKER]: `${MOVED}\n` });
    const exec = scriptedExec();
    valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(exec.calls).toHaveLength(FIVE);
    expect(files.texts.get(MARKER)).toBe(`${MAIN}\n`);
  });

  it('[ADRU-13] with no prepare asked an unprepared room is returned as it is and prepared false (valid)', async () => {
    const git = gitWith();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder()))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'made',
      prepared: false,
      kept: [],
    });
  });

  it('[ADRU-14] a failed prepare is reported with its cause and log and writes no marker (invalid)', async () => {
    const git = gitWith();
    const files = memoryFolder();
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1] });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'prepare-failed',
      path: SLOT_ROOM,
      cause: 'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
      log: '/main/.git/scratch/run/logs/prepare-1.log',
      kept: [],
    });
    expect(files.texts.has(MARKER)).toBe(false);
  });

  it('[ADRU-15] a stop during the prepare is reported as stopped and writes no marker (exceptional)', async () => {
    const git = gitWith();
    const files = memoryFolder(HOOKED);
    const controller = stopper();
    const exec = scriptedExec(
      {},
      {
        onCall: (_input, index) => {
          if (index === 1) controller.abort();
        },
      },
    );
    const got = valueOf(
      await run(acquireRoom(git, serialLock(), askOf(files, exec, controller.signal))),
    );
    expect(got).toStrictEqual({ kind: 'stopped', path: SLOT_ROOM });
    expect(files.texts.has(MARKER)).toBe(false);
  });

  it('[ADRU-16] an origin/main that cannot be read or resolved, or a worktree list that cannot be read, fails the acquire before any change (exceptional)', async () => {
    const unread = gitWith();
    unread.failNext('revParse', 'fatal: bad ref');
    expect(
      valueOf(await run(acquireRoom(unread, serialLock(), askOf(memoryFolder())))),
    ).toStrictEqual({ kind: 'failed', detail: 'fatal: bad ref', kept: [] });
    const missing = fakeGit();
    expect(
      valueOf(await run(acquireRoom(missing, serialLock(), askOf(memoryFolder())))),
    ).toStrictEqual({ kind: 'failed', detail: 'origin/main cannot be resolved', kept: [] });
    const listed = gitWith();
    listed.failNext('worktrees', 'fatal: no list');
    expect(
      valueOf(await run(acquireRoom(listed, serialLock(), askOf(memoryFolder())))),
    ).toStrictEqual({ kind: 'failed', detail: 'fatal: no list', kept: [] });
    for (const git of [unread, missing, listed]) {
      expect(methods(git)).not.toContain('addWorktree');
      expect(methods(git)).not.toContain('removeWorktree');
    }
  });

  it('[ADRU-17] a failed add at the slot path is reported with the stderr of git (invalid)', async () => {
    const git = gitWith();
    git.failNext('addWorktree', 'fatal: cannot lock ref');
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder()))));
    expect(got).toStrictEqual({ kind: 'failed', detail: 'fatal: cannot lock ref', kept: [] });
  });

  it('[ADRU-18] the retire removes the idle slot rooms of this runner with the plain remove and ignores run rooms and rooms of another runner (valid)', async () => {
    const other = slotRoomPathOf(MAIN_CLONE, '.worktrees', 'hd-worker-2');
    const git = gitWith({
      worktrees: [
        { path: SLOT_ROOM, head: MAIN, branch: undefined },
        { path: other, head: MAIN, branch: undefined },
        { path: RUN_ROOM, head: MAIN, branch: undefined },
      ],
      marks: { [SLOT_ROOM]: OLD_RUN, [other]: OLD_RUN, [RUN_ROOM]: RUN },
      instances: { [SLOT_ROOM]: INSTANCE, [other]: 'inst-b', [RUN_ROOM]: INSTANCE },
    });
    const ends = valueOf(
      await run(retireRooms(git, serialLock(), { root: ROOT, instance: INSTANCE })),
    );
    expect(ends).toStrictEqual([{ path: SLOT_ROOM, kind: 'removed' }]);
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [SLOT_ROOM, false] },
    ]);
  });

  it('[ADRU-19] the retire keeps a slot room with a change and names the reason, and a list that cannot be read retires nothing (invalid)', async () => {
    const git = carriedGit({ statuses: { [SLOT_ROOM]: ['?? notes.md'] } });
    const ends = valueOf(
      await run(retireRooms(git, serialLock(), { root: ROOT, instance: INSTANCE })),
    );
    expect(ends).toStrictEqual([
      { path: SLOT_ROOM, kind: 'kept', reason: `the room ${SLOT_ROOM} holds 1 changed paths` },
    ]);
    const broken = carriedGit();
    broken.failNext('worktrees', 'fatal: no list');
    expect(
      valueOf(await run(retireRooms(broken, serialLock(), { root: ROOT, instance: INSTANCE }))),
    ).toStrictEqual([]);
    expect(methods(broken)).not.toContain('removeWorktree');
  });

  it('[ADRU-20] a room whose instance cannot be read is not reused as it stands, the safe removal reads it again, and a retire skips it (exceptional)', async () => {
    const reused = carriedGit();
    reused.failNext('readWorktreeInstance', 'cannot read instance');
    const got = valueOf(await run(acquireRoom(reused, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made' });
    expect(methods(reused).filter((method) => method === 'removeWorktree')).toHaveLength(1);
    const retired = carriedGit();
    retired.failNext('readWorktreeInstance', 'cannot read instance');
    expect(
      valueOf(await run(retireRooms(retired, serialLock(), { root: ROOT, instance: INSTANCE }))),
    ).toStrictEqual([]);
  });
});
