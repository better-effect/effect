import { createHash } from 'node:crypto';
import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { HOOK_FILE } from '../src/prepare.ts';
import { roomPathOf } from '../src/room.ts';
import {
  MODULES_FILE,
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
const BUILT_ENTRIES = ['dist-a/index.js', 'dist-b/main.js'];
const MODULES_TEXT = 'layout: hoisted';
const HASH = createHash('sha256').update(MODULES_TEXT).digest('hex');
function preparedFiles(room: string): Record<string, string> {
  const files: Record<string, string> = {
    [`${room}/${HOOK_FILE}`]: 'hook',
    [`${room}/${MODULES_FILE}`]: MODULES_TEXT,
  };
  for (const entry of BUILT_ENTRIES) files[`${room}/${entry}`] = 'built';
  return files;
}

function without(files: Readonly<Record<string, string>>, ...keys: string[]) {
  return Object.fromEntries(Object.entries(files).filter(([key]) => !keys.includes(key)));
}

const HOOKED: Readonly<Record<string, string>> = {
  ...preparedFiles(SLOT_ROOM),
  ...preparedFiles(RUN_ROOM),
};
const PREPARED = { [`${SLOT_ROOM}::${ROOM_PREPARED_FILE}`]: `${MAIN}\n${HASH}\n` };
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
    gitFiles: PREPARED,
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
    built: BUILT_ENTRIES,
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

async function markerOf(git: ReturnType<typeof fakeGit>): Promise<string | undefined> {
  return valueOf(await run(git.readGitFile(SLOT_ROOM, ROOM_PREPARED_FILE)));
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('room reuse: unit tests generated from this BDD description: Given a slot, the path of its room under the scratch folder of the slot, a fake git, a fake run folder and a scripted exec, When the runner acquires the room for an order and when the runner retires the rooms, Then a missing room is made and prepared once and carries a marker with the sha it was prepared at, a room of an earlier order of the same runner that is detached at the current origin/main, has no process, no changed path and no ignored work path is marked with the new run and used again with no new prepare, a clean room of this runner with no process that is detached at an older main moves to the current main in place with a detached checkout and is prepared again over its kept build folders (ADRU-05, ADRU-30 to ADRU-37), a room on a branch or with a change, a process, an ignored work path or another instance moves nowhere and is kept or removed with the plain remove and made again, a failed checkout or a failed mark after the checkout falls back to the remove and the new room, a room that cannot be removed safely is kept and named and the order gets the room of its own run instead, a room of another runner is never touched, a failed prepare or a stop is reported and writes no marker, and the retire removes only the idle slot rooms of this runner and keeps and names the others (ADRU-20)', () => {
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
    expect(await markerOf(git)).toBe(`${MAIN}\n${HASH}\n`);
  });

  it('[ADRU-03] a room of an earlier order that is clean, detached at the current main and prepared is marked with the new run and used with no add and no prepare (valid)', async () => {
    const git = carriedGit();
    const files = memoryFolder(HOOKED);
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
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'same-run', prepared: true });
    expect(exec.calls).toHaveLength(0);
    expect(methods(git)).not.toContain('markWorktree');
    expect(methods(git)).not.toContain('addWorktree');
  });

  it('[ADRU-05] a clean room at an older main moves to main in place after the instance, process and change checks, is marked with the new run and prepared again over its kept folders, and nothing is removed or added (valid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
      gitFiles: { [`${SLOT_ROOM}::${ROOM_PREPARED_FILE}`]: `${MOVED}\n${HASH}\n` },
    });
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'moved',
      prepared: true,
      kept: [],
    });
    expect(git.calls.filter((call) => call.method === 'checkoutDetached')).toStrictEqual([
      { method: 'checkoutDetached', args: [SLOT_ROOM, MAIN] },
    ]);
    expect(methods(git)).not.toContain('removeWorktree');
    expect(methods(git)).not.toContain('addWorktree');
    const order = methods(git);
    for (const before of ['readWorktreeInstance', 'processesIn', 'status']) {
      expect(order.indexOf(before)).toBeLessThan(order.indexOf('checkoutDetached'));
    }
    expect(order.indexOf('checkoutDetached')).toBeLessThan(order.lastIndexOf('markWorktree'));
    expect(git.calls.filter((call) => call.method === 'markWorktree')).toStrictEqual([
      { method: 'markWorktree', args: [SLOT_ROOM, RUN, INSTANCE] },
    ]);
    expect(exec.calls).toHaveLength(FIVE);
    expect(exec.calls.every((call) => call.cwd === SLOT_ROOM)).toBe(true);
    expect(await markerOf(git)).toBe(`${MAIN}\n${HASH}\n`);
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
    const files = memoryFolder(HOOKED);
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
    const git = carriedGit({ gitFiles: {} });
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused', prepared: true });
    expect(exec.calls).toHaveLength(FIVE);
    expect(methods(git)).not.toContain('addWorktree');
    expect(await markerOf(git)).toBe(`${MAIN}\n${HASH}\n`);
  });

  it('[ADRU-12] a marker with another sha than the head of the room does not count as prepared (invalid)', async () => {
    const git = carriedGit({
      gitFiles: { [`${SLOT_ROOM}::${ROOM_PREPARED_FILE}`]: `${MOVED}\n${HASH}\n` },
    });
    const files = memoryFolder(HOOKED);
    const exec = scriptedExec();
    valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(exec.calls).toHaveLength(FIVE);
    expect(await markerOf(git)).toBe(`${MAIN}\n${HASH}\n`);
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
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1, 1] });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toStrictEqual({
      kind: 'prepare-failed',
      path: SLOT_ROOM,
      cause: 'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
      log: '/main/.git/scratch/run/logs/prepare-1.log',
      kept: [],
    });
    expect(await markerOf(git)).toBeUndefined();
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
    expect(await markerOf(git)).toBeUndefined();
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

  it('[ADRU-21] the marker lives in the git folder of the room with the head and the hash of the module list, and no file of the work tree carries it (valid, invalid)', async () => {
    const git = gitWith();
    const files = memoryFolder(HOOKED);
    valueOf(await run(acquireRoom(git, serialLock(), askOf(files, scriptedExec()))));
    expect(git.calls.filter((call) => call.method === 'writeGitFile')).toStrictEqual([
      {
        method: 'writeGitFile',
        args: [SLOT_ROOM, ROOM_PREPARED_FILE, `${MAIN}\n${HASH}\n`],
      },
    ]);
    expect([...files.texts.keys()].some((key) => key.endsWith(ROOM_PREPARED_FILE))).toBe(false);
    expect(files.calls.some((call) => call.includes('.nx/room-prepared'))).toBe(false);
  });

  it('[ADRU-22] a marker file that a model writes into the work tree is no proof, only the marker in the git folder counts (invalid)', async () => {
    const git = carriedGit({ gitFiles: {} });
    const files = memoryFolder({ ...HOOKED, [`${SLOT_ROOM}/.nx/room-prepared`]: `${MAIN}\n` });
    const exec = scriptedExec();
    valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(exec.calls).toHaveLength(FIVE);
  });

  it('[ADRU-23] a changed module list is prepared again in place with no failure, and the marker holds the new hash (invalid)', async () => {
    const git = carriedGit();
    const files = memoryFolder({ ...HOOKED, [`${SLOT_ROOM}/${MODULES_FILE}`]: 'layout: other' });
    const exec = scriptedExec();
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(files, exec))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused', prepared: true });
    expect(exec.calls).toHaveLength(FIVE);
    const fresh = createHash('sha256').update('layout: other').digest('hex');
    expect(await markerOf(git)).toBe(`${MAIN}\n${fresh}\n`);
  });

  it('[ADRU-24] a missing built entry of a package that the prepare builds, one by one, is prepared again in place with no failure (invalid)', async () => {
    for (const entry of BUILT_ENTRIES) {
      const git = carriedGit();
      const seeded = without(HOOKED, `${SLOT_ROOM}/${entry}`);
      const exec = scriptedExec();
      const got = valueOf(
        await run(acquireRoom(git, serialLock(), askOf(memoryFolder(seeded), exec))),
      );
      expect(got, entry).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused' });
      expect(exec.calls, entry).toHaveLength(FIVE);
    }
  });

  it('[ADRU-25] a room with no module list is not marked after the prepare and is reported as not prepared, and a marker that cannot be read counts as not prepared (exceptional)', async () => {
    const bare = carriedGit({ gitFiles: {} });
    const seeded = without(HOOKED, `${SLOT_ROOM}/${MODULES_FILE}`);
    const got = valueOf(
      await run(acquireRoom(bare, serialLock(), askOf(memoryFolder(seeded), scriptedExec()))),
    );
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, prepared: false });
    expect(await markerOf(bare)).toBeUndefined();
    const unread = carriedGit();
    unread.failNext('readGitFile', 'cannot read');
    const exec = scriptedExec();
    valueOf(await run(acquireRoom(unread, serialLock(), askOf(memoryFolder(HOOKED), exec))));
    expect(exec.calls).toHaveLength(FIVE);
  });

  it('[ADRU-26] a marker that cannot be written leaves the room ready and not prepared, and the next order prepares it again (exceptional)', async () => {
    const git = carriedGit({ gitFiles: {} });
    git.failNext('writeGitFile', 'disk full');
    const got = valueOf(
      await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED), scriptedExec()))),
    );
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, prepared: false });
  });

  it('[ADRU-27] with no built entry asked a room is reused on the marker and the module list alone (valid)', async () => {
    const git = carriedGit();
    const seeded = without(HOOKED, ...BUILT_ENTRIES.map((entry) => `${SLOT_ROOM}/${entry}`));
    const exec = scriptedExec();
    const ask = { ...askOf(memoryFolder(seeded), exec), built: [] };
    const got = valueOf(await run(acquireRoom(git, serialLock(), ask)));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'reused', prepared: true });
    expect(exec.calls).toHaveLength(0);
  });

  it('[ADRU-28] the marker sha is compared with the head that the main clone lists for the room, never with the head that the room itself reports (invalid, valid)', async () => {
    const forged = carriedGit({
      marks: { [SLOT_ROOM]: RUN },
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
      heads: { [SLOT_ROOM]: MAIN },
    });
    const exec = scriptedExec();
    valueOf(await run(acquireRoom(forged, serialLock(), askOf(memoryFolder(HOOKED), exec))));
    expect(exec.calls).toHaveLength(FIVE);
    expect(await markerOf(forged)).toBe(`${MOVED}\n${HASH}\n`);
    const honest = carriedGit({ heads: { [SLOT_ROOM]: MOVED, [RUN_ROOM]: MOVED } });
    const quiet = scriptedExec();
    const got = valueOf(
      await run(acquireRoom(honest, serialLock(), askOf(memoryFolder(HOOKED), quiet))),
    );
    expect(got).toMatchObject({ kind: 'ready', how: 'reused', prepared: true });
    expect(quiet.calls).toHaveLength(0);
    expect(honest.calls.filter((call) => call.method === 'head')).toStrictEqual([]);
  });

  it('[ADRU-29] a room whose status cannot be read because its git folder is not the one the main clone lists is kept, never reused and never forced (exceptional)', async () => {
    const git = carriedGit();
    for (let times = 0; times < 2; times += 1) {
      git.failNext('status', 'the git folder of the room is not one that the main clone lists');
    }
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({
      kind: 'ready',
      path: RUN_ROOM,
      how: 'made',
      kept: [{ path: SLOT_ROOM }],
    });
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    expect(
      git.calls.filter((call) => call.method === 'markWorktree').map((call) => call.args[0]),
    ).toStrictEqual([RUN_ROOM]);
  });

  it('[ADRU-30] a room at an older main with no marker is prepared again after the move, and with no prepare asked it is moved and reported as not prepared (valid)', async () => {
    const behind = [{ path: SLOT_ROOM, head: MOVED, branch: undefined }];
    const unmarked = carriedGit({
      worktrees: behind,
      gitFiles: {},
    });
    const exec = scriptedExec();
    const files = memoryFolder(HOOKED);
    expect(
      valueOf(await run(acquireRoom(unmarked, serialLock(), askOf(files, exec)))),
    ).toMatchObject({
      kind: 'ready',
      how: 'moved',
      prepared: true,
    });
    expect(exec.calls).toHaveLength(FIVE);
    expect(await markerOf(unmarked)).toBe(`${MAIN}\n${HASH}\n`);
    const bare = carriedGit({ worktrees: behind, gitFiles: {} });
    expect(valueOf(await run(acquireRoom(bare, serialLock(), askOf(files))))).toStrictEqual({
      kind: 'ready',
      path: SLOT_ROOM,
      how: 'moved',
      prepared: false,
      kept: [],
    });
  });

  it('[ADRU-31] a room at an older main with a changed path or an ignored work path is not moved, it is kept, named and never forced (invalid)', async () => {
    const behind = [{ path: SLOT_ROOM, head: MOVED, branch: undefined }];
    for (const patch of [
      { statuses: { [SLOT_ROOM]: [' M AGENTS.md'] } },
      { ignored: { [SLOT_ROOM]: ['notes/todo.txt'] } },
    ]) {
      const git = carriedGit({ worktrees: behind, ...patch });
      const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
      expect(got).toMatchObject({ kind: 'ready', path: RUN_ROOM, how: 'made' });
      expect(methods(git)).not.toContain('checkoutDetached');
      expect(methods(git)).not.toContain('removeWorktree');
    }
  });

  it('[ADRU-32] a room at an older main that belongs to another runner is not moved and not removed (invalid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
      instances: { [SLOT_ROOM]: 'inst-b' },
    });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: RUN_ROOM, how: 'made' });
    expect(methods(git)).not.toContain('checkoutDetached');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRU-33] a room at an older main where a process still works is not moved and not removed (invalid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
      processes: { [SLOT_ROOM]: [{ pid: 77, command: 'node serve.js' }] },
    });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: RUN_ROOM, how: 'made' });
    expect(methods(git)).not.toContain('checkoutDetached');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRU-34] a room on a branch at an older main is not moved, it is removed with the plain remove and made again (invalid)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: 'issue-1' }],
    });
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made' });
    expect(methods(git)).not.toContain('checkoutDetached');
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [SLOT_ROOM, false] },
    ]);
  });

  it('[ADRU-35] a checkout that fails falls back to the plain remove and a new room, and the order does not fail (exceptional)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
    });
    git.failNext('checkoutDetached', 'error: Your local changes would be overwritten');
    const exec = scriptedExec();
    const got = valueOf(
      await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED), exec))),
    );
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
    expect(methods(git)).toContain('addWorktree');
    expect(exec.calls).toHaveLength(FIVE);
  });

  it('[ADRU-36] a mark that fails after the checkout falls back to the plain remove and a new room (exceptional)', async () => {
    const git = carriedGit({
      worktrees: [{ path: SLOT_ROOM, head: MOVED, branch: undefined }],
    });
    git.failNext('markWorktree', 'fatal: cannot write the mark');
    const got = valueOf(await run(acquireRoom(git, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', path: SLOT_ROOM, how: 'made' });
    expect(methods(git)).toContain('checkoutDetached');
    expect(methods(git)).toContain('removeWorktree');
    expect(methods(git)).toContain('addWorktree');
  });

  it('[ADRU-37] an origin/main that cannot be resolved moves no room, and a room already at main is marked and not moved (exceptional, valid)', async () => {
    const behind = [{ path: SLOT_ROOM, head: MOVED, branch: undefined }];
    const lost = carriedGit({ worktrees: behind });
    lost.failNext('revParse', 'fatal: bad ref');
    const failed = valueOf(await run(acquireRoom(lost, serialLock(), askOf(memoryFolder()))));
    expect(failed).toMatchObject({ kind: 'failed' });
    expect(methods(lost)).not.toContain('checkoutDetached');
    const same = carriedGit();
    const got = valueOf(await run(acquireRoom(same, serialLock(), askOf(memoryFolder(HOOKED)))));
    expect(got).toMatchObject({ kind: 'ready', how: 'reused' });
    expect(methods(same)).not.toContain('checkoutDetached');
  });
});
