import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { RETIRE_PARALLEL, retireRooms } from '../src/room-retire.ts';
import type { RetireInput, RoomEnd } from '../src/room-retire.ts';
import { slotRoomPathOf } from '../src/room-reuse.ts';
import { isSamePath, worktreesRootOf } from '../src/worktrees-root.ts';
import { removeRoom, removeRoomInTime, roomPathOf } from '../src/room.ts';

const MAIN_CLONE = '/main';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const RUN = 'octo/mbp/hd-worker-1@20261221T100000Z';
const SLOTS = Array.from({ length: 21 }, (_, at) => `hd-worker-${String(at + 1)}`);
const roomOf = (slot: string): string => slotRoomPathOf(MAIN_CLONE, '.worktrees', slot);
const FIRST = roomOf('hd-worker-1');

function gitWith(slots: readonly string[], patch: Parameters<typeof fakeGit>[0] = {}) {
  const rooms = slots.map(roomOf);
  return fakeGit({
    remote: { 'origin/main': MAIN },
    worktrees: rooms.map((path) => ({ path, head: MAIN, branch: undefined })),
    marks: Object.fromEntries(rooms.map((path) => [path, RUN])),
    instances: Object.fromEntries(rooms.map((path) => [path, INSTANCE])),
    ...patch,
  });
}

function inputOf(patch: Partial<RetireInput> = {}): RetireInput {
  return {
    mainClone: MAIN_CLONE,
    worktreesFolder: '.worktrees',
    slots: SLOTS,
    instance: INSTANCE,
    runs: new Set([RUN]),
    inTime: () => true,
    ...patch,
  };
}

function removals(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

const LIMIT = 1000;
const CHECK_CALLS = [
  'readWorktreeInstance',
  'readWorktreeMark',
  'readWorktreeMark',
  'readWorktreeInstance',
  'countCommits',
  'status',
  'indexTags',
  'ignored',
  'processesIn',
  'readWorktreeMark',
  'readWorktreeInstance',
] as const;

function crossingGit(
  git: ReturnType<typeof fakeGit>,
  clock: ReturnType<typeof fakeClock>,
  crossing: number,
): GitPort {
  let done = 0;
  const timed = <A, E>(work: Op<A, E>): Op<A, E> =>
    op<{ errors: E }>('timed-git-call')(async (ctx) => {
      const value = await ctx.use(work);
      done += 1;
      if (done === crossing) await clock.advance(LIMIT);
      return value;
    });
  return {
    ...git,
    readWorktreeInstance: (path) => timed(git.readWorktreeInstance(path)),
    readWorktreeMark: (path) => timed(git.readWorktreeMark(path)),
    countCommits: (cwd, range) => timed(git.countCommits(cwd, range)),
    status: (cwd) => timed(git.status(cwd)),
    indexTags: (cwd) => timed(git.indexTags(cwd)),
    ignored: (cwd) => timed(git.ignored(cwd)),
    processesIn: (path) => timed(git.processesIn(path)),
  };
}

describe('retire of the slot rooms: unit tests generated from this BDD description: Given a runner that ends and the rooms that its slots kept, When the runner retires the rooms, Then only the rooms of its own slots with its own instance mark are read and removed with the plain remove, a few rooms are checked at the same time, each end is told at once, a room with a change is kept with its reason, no check and no removal starts after the time limit and those rooms are left, a room that another run or runner marked while its removal waited for the git lock is kept, a room whose mark is no ended run of this director is kept, and a list or an instance that cannot be read removes nothing (ADRT-01 to ADRT-07 and ADRT-51 to ADRT-53), and a configured folder with redundant path parts names the same rooms as the list of git (ADRT-54 to ADRT-55)', () => {
  it('[ADRT-01] every clean room of the slots is removed with the plain remove, and the number found and each end are told (valid)', async () => {
    const git = gitWith(SLOTS);
    const told: (number | RoomEnd)[] = [];
    const ends = valueOf(
      await run(
        retireRooms(
          git,
          serialLock(),
          inputOf({ onFound: (rooms) => told.push(rooms), onEnd: (end) => told.push(end) }),
        ),
      ),
    );
    expect(ends).toHaveLength(SLOTS.length);
    expect(ends.every((end) => end.kind === 'removed')).toBe(true);
    expect(told[0]).toBe(SLOTS.length);
    expect(told).toHaveLength(SLOTS.length + 1);
    expect(removals(git)).toHaveLength(SLOTS.length);
    expect(removals(git)).toContainEqual([FIRST, false]);
  });

  it('[ADRT-02] a room of a slot of no part of this run, a room of one run and a room of another runner are not touched (invalid)', async () => {
    const other = roomOf('hd-worker-2');
    const stranger = roomOf('someone');
    const runRoom = roomPathOf(MAIN_CLONE, '.worktrees', RUN);
    const paths = [FIRST, other, stranger, runRoom];
    const git = gitWith([], {
      worktrees: paths.map((path) => ({ path, head: MAIN, branch: undefined })),
      marks: Object.fromEntries(paths.map((path) => [path, RUN])),
      instances: {
        [FIRST]: INSTANCE,
        [other]: 'inst-b',
        [stranger]: INSTANCE,
        [runRoom]: INSTANCE,
      },
    });
    const ends = valueOf(await run(retireRooms(git, serialLock(), inputOf())));
    expect(ends).toStrictEqual([{ path: FIRST, kind: 'removed' }]);
    expect(removals(git)).toStrictEqual([[FIRST, false]]);
    const read = git.calls.filter((call) => call.args[0] === stranger || call.args[0] === runRoom);
    expect(read).toStrictEqual([]);
  });

  it('[ADRT-03] a room with a change is kept with its reason (invalid)', async () => {
    const git = gitWith(['hd-worker-1'], { statuses: { [FIRST]: ['?? notes.md'] } });
    expect(valueOf(await run(retireRooms(git, serialLock(), inputOf())))).toStrictEqual([
      { path: FIRST, kind: 'kept', reason: `the room ${FIRST} holds 1 changed paths` },
    ]);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADRT-04] rooms are checked in parallel up to the bound (valid)', async () => {
    const git = gitWith(SLOTS);
    let active = 0;
    let peak = 0;
    const slow: typeof git = {
      ...git,
      readWorktreeInstance: (path) =>
        op('slow-instance')(async (ctx) => {
          active += 1;
          peak = Math.max(peak, active);
          await ctx.sleep(1);
          active -= 1;
          return path === '' ? undefined : INSTANCE;
        }),
    };
    valueOf(await run(retireRooms(slow, serialLock(), inputOf())));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(RETIRE_PARALLEL * 2);
  });

  it('[ADRT-05] after the time limit no room is read, a check that runs stops at its next step, and no removal starts (exceptional)', async () => {
    const git = gitWith(SLOTS);
    const late = valueOf(
      await run(retireRooms(git, serialLock(), inputOf({ inTime: () => false }))),
    );
    expect(late).toHaveLength(SLOTS.length);
    expect(late.every((end) => end.kind === 'left')).toBe(true);
    expect(git.calls.map((call) => call.method)).toStrictEqual(['worktrees']);
    for (const steps of [1, 3, 5]) {
      let asked = 0;
      const inTime = (): boolean => (asked += 1) < steps;
      const one = gitWith(['hd-worker-1']);
      const owner = { path: FIRST, runID: RUN, instance: INSTANCE, inTime };
      expect(valueOf(await run(removeRoomInTime(one, serialLock(), owner)))).toStrictEqual({
        kind: 'left',
      });
      expect(removals(one)).toStrictEqual([]);
    }
    const plain = gitWith(['hd-worker-1']);
    const owner = { runID: RUN, instance: INSTANCE };
    expect(valueOf(await run(removeRoom(plain, serialLock(), FIRST, owner)))).toStrictEqual({
      kind: 'removed',
    });
  });

  it('[ADRT-06] a list that cannot be read fails with the git error, a room whose instance cannot be read is kept with the reason, and neither removes a room (exceptional)', async () => {
    const broken = gitWith(['hd-worker-1']);
    broken.failNext('worktrees', 'fatal: no list');
    const found: number[] = [];
    const input = inputOf({ onFound: (rooms) => found.push(rooms) });
    expect(await run(retireRooms(broken, serialLock(), input))).toMatchObject({
      kind: 'failure',
      error: { name: 'GitError', stderr: 'fatal: no list' },
    });
    expect(found).toStrictEqual([]);
    const unread = gitWith(['hd-worker-1']);
    unread.failNext('readWorktreeInstance', 'cannot read instance');
    expect(valueOf(await run(retireRooms(unread, serialLock(), inputOf())))).toStrictEqual([
      {
        path: FIRST,
        kind: 'kept',
        reason: `the instance of the room ${FIRST} cannot be read: cannot read instance`,
      },
    ]);
    expect([...removals(broken), ...removals(unread)]).toStrictEqual([]);
  });

  it('[ADRT-54] a path with redundant parts is the same place as the path that git lists, and another folder is not (valid, invalid)', () => {
    expect(isSamePath('/main/./.worktrees/run/room', '/main/.worktrees/run/room')).toBe(true);
    expect(isSamePath('/main/.worktrees//run/room/', '/main/.worktrees/run/room')).toBe(true);
    expect(isSamePath('/main/.worktrees/run/room', '/main/.worktrees/other/room')).toBe(false);
    expect(isSamePath('', '/main/.worktrees/run/room')).toBe(false);
    expect(worktreesRootOf('/main', '.worktrees')).toBe('/main/.worktrees');
  });

  it.each(['./.worktrees', '.worktrees/', './/.worktrees', 'old/../.worktrees'])(
    '[ADRT-55] with the configured folder %s the rooms that git lists are found and removed (exceptional)',
    async (worktreesFolder) => {
      const git = gitWith(['hd-worker-1']);
      const found: number[] = [];
      const input = inputOf({ worktreesFolder, onFound: (rooms) => found.push(rooms) });
      const ends = valueOf(await run(retireRooms(git, serialLock(), input)));
      expect(found).toStrictEqual([1]);
      expect(ends).toStrictEqual([{ path: FIRST, kind: 'removed' }]);
      expect(worktreesRootOf(MAIN_CLONE, worktreesFolder)).toBe('/main/.worktrees');
    },
  );

  it('[ADRT-53] a room that names no instance is kept with the reason, and a room of another instance is skipped with no end (invalid)', async () => {
    const unnamed = gitWith(['hd-worker-1'], { instances: {} });
    expect(valueOf(await run(retireRooms(unnamed, serialLock(), inputOf())))).toStrictEqual([
      {
        path: FIRST,
        kind: 'kept',
        reason: `the instance of the room ${FIRST} cannot be read: the room names no instance`,
      },
    ]);
    const foreign = gitWith(['hd-worker-1'], { instances: { [FIRST]: 'inst-b' } });
    expect(valueOf(await run(retireRooms(foreign, serialLock(), inputOf())))).toStrictEqual([]);
    expect([...removals(unnamed), ...removals(foreign)]).toStrictEqual([]);
  });

  it.each([
    {
      by: 'a newer run',
      runID: 'newer-run',
      instance: INSTANCE,
      reason: `the mark of the room ${FIRST} is "newer-run", not this run`,
    },
    {
      by: 'another runner',
      runID: RUN,
      instance: 'inst-b',
      reason: `the instance of the room ${FIRST} is "inst-b", not this runner`,
    },
  ])(
    '[ADRT-51] a room that $by marks while its removal waits for the git lock is kept (exceptional)',
    async ({ runID, instance, reason }) => {
      const git = gitWith(['hd-worker-1']);
      const lock = serialLock();
      let checked: () => void = () => undefined;
      const allChecked = new Promise<void>((resolve) => {
        checked = resolve;
      });
      const watched: GitPort = {
        ...git,
        processesIn: (path) =>
          op<{ errors: GitError }>('watched-processes')(async (ctx) => {
            const listed = await ctx.use(git.processesIn(path));
            checked();
            return listed;
          }),
      };
      const otherRemoval = run(
        lock.run(
          op<{ errors: GitError }>('other-removal')(async (ctx) => {
            await allChecked;
            await ctx.use(git.markWorktree(FIRST, runID, instance));
          }),
        ),
      );
      const ends = valueOf(await run(retireRooms(watched, lock, inputOf())));
      await otherRemoval;
      expect(ends).toStrictEqual([{ path: FIRST, kind: 'kept', reason }]);
      expect(removals(git)).toStrictEqual([]);
    },
  );

  it('[ADRT-52] a room that a restarted runner of the same home marked before the first read, a room with no mark and a room whose mark cannot be read are kept, and nothing takes the expected run from the room (invalid, exceptional)', async () => {
    const reasonOf = async (git: ReturnType<typeof gitWith>): Promise<unknown> => {
      const ends = valueOf(await run(retireRooms(git, serialLock(), inputOf())));
      expect(removals(git)).toStrictEqual([]);
      return ends;
    };
    const kept = (reason: string) => [{ path: FIRST, kind: 'kept', reason }];
    const remarked = gitWith(['hd-worker-1'], { marks: { [FIRST]: 'newer-run' } });
    expect(await reasonOf(remarked)).toStrictEqual(
      kept(`the mark of the room ${FIRST} is "newer-run", not an ended run of this director`),
    );
    const unmarked = gitWith(['hd-worker-1'], { marks: {} });
    expect(await reasonOf(unmarked)).toStrictEqual(
      kept(`the mark of the room ${FIRST} is "", not an ended run of this director`),
    );
    const unread = gitWith(['hd-worker-1']);
    unread.failNext('readWorktreeMark', 'cannot read mark');
    expect(await reasonOf(unread)).toStrictEqual(
      kept(`the mark of the room ${FIRST} cannot be read: cannot read mark`),
    );
  });

  it('[ADRT-07] the git call that crosses the time limit is the last one, whichever call it is, and the room is left (exceptional)', async () => {
    for (const [at, last] of CHECK_CALLS.entries()) {
      const clock = fakeClock();
      const git = gitWith(['hd-worker-1']);
      const slow = crossingGit(git, clock, at + 1);
      const inTime = (): boolean => clock.now() < LIMIT;
      const ends = valueOf(await run(retireRooms(slow, serialLock(), inputOf({ inTime }))));
      expect(ends).toStrictEqual([{ path: FIRST, kind: 'left' }]);
      expect(git.calls.map((call) => call.method)).toStrictEqual([
        'worktrees',
        ...CHECK_CALLS.slice(0, at + 1),
      ]);
      expect(git.calls.at(-1)?.method).toBe(last);
    }
  });
});
