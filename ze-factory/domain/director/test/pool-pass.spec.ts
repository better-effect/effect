import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import { DEFAULT_ROOM_POOL, serialLock, valueOp } from '@better-effect/zf-model';
import type { RoomPoolConfig } from '@better-effect/zf-model';
import type { Exec, GitPort, WorktreeAdd } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, fakeLog, scriptedExec } from '@better-effect/zf-testkit';
import { poolMarkOf, poolNoteText, poolRoomPathOf } from '@better-effect/zf-worktrees';
import type { PoolNote } from '@better-effect/zf-worktrees';
import { POOL_RETRY_BASE_MS, poolPass } from '../src/pool-pass.ts';
import type { PoolPorts } from '../src/pool-pass.ts';
import { newPoolMemory, poolPaths, spareRooms } from '../src/pool-state.ts';
import type { PoolMemory, PoolReport } from '../src/pool-state.ts';
import { takeRoomFor } from '../src/pool-take.ts';

const ROOT = '/main/.worktrees';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const SLOT_RUN = 'octo/mbp/mbp-worker-1@20261224T100000Z';
const START = Date.UTC(2026, 11, 24, 10, 0, 0);
const SECOND = 1000;
const MINUTE = 60_000;
const GB = 1_000_000_000;
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const ON: RoomPoolConfig = { ...DEFAULT_ROOM_POOL, size: 2, minFreeGb: 1 };
const FILES = Object.fromEntries(
  Array.from({ length: 900 }, (_, at) => poolRoomPathOf(ROOT, markAt(at - 100))).flatMap((room) => [
    [`${room}/.husky/_/pre-push`, 'hook'],
    [`${room}/node_modules/.modules.yaml`, 'modules'],
  ]),
);

function markAt(second: number): string {
  return poolMarkOf('octo', 'mbp', START + second * SECOND);
}

function rigOf(
  patch: {
    readonly config?: Partial<RoomPoolConfig>;
    readonly free?: number;
    readonly git?: Parameters<typeof fakeGit>[0];
    readonly codes?: Parameters<typeof scriptedExec>[0];
    readonly onCall?: () => void;
    readonly load?: () => number;
    readonly freeMemory?: () => number;
    readonly spareLane?: () => boolean;
  } = {},
) {
  const clock = { now: START };
  const exec = scriptedExec(
    patch.codes,
    patch.onCall === undefined ? {} : { onCall: patch.onCall },
  );
  const git = fakeGit({ remote: { 'origin/main': MAIN }, ...patch.git });
  const log = fakeLog();
  const ports: PoolPorts = {
    git,
    lock: serialLock(),
    files: { ...memoryFolder(FILES), list: () => valueOp([]) },
    instance: INSTANCE,
    built: [],
    log,
    now: () => clock.now,
    config: { ...ON, ...patch.config },
    execFor: () => exec,
    login: () => 'octo',
    machine: () => 'mbp',
    root: ROOT,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    times: { stepMs: {}, attempts: 1 },
    freeBytes: () => valueOp(patch.free ?? 50 * GB),
    runDirOf: (mark) => `/main/runs/${mark}`,
    ...(patch.load === undefined ? {} : { load: patch.load }),
    ...(patch.freeMemory === undefined ? {} : { freeMemory: patch.freeMemory }),
    ...(patch.spareLane === undefined ? {} : { spareLane: patch.spareLane }),
  };
  const memory = newPoolMemory();
  const pass = async (afterMs = SECOND): Promise<PoolReport> => {
    clock.now += afterMs;
    return valueOf(await run(poolPass(ports, memory, clock.now)));
  };
  const events = (name: string): readonly unknown[] =>
    log.events.filter((event) => event.event === name).map((event) => event.detail);
  return { clock, exec, git, log, ports, memory, pass, events };
}

function noteAt(sha: string, second = 0): PoolNote {
  return {
    sha,
    at: new Date(START + second * SECOND).toISOString(),
    modules: 'x',
    projects: [],
    steps: {},
  };
}

function seeded(
  rooms: readonly { readonly at: number; readonly sha: string; readonly note?: false }[],
) {
  const paths = rooms
    .map((room) => ({ ...room, mark: markAt(room.at) }))
    .map((room) => ({
      ...room,
      path: poolRoomPathOf(ROOT, room.mark),
    }));
  return {
    worktrees: paths.map((room) => ({ path: room.path, head: room.sha, branch: undefined })),
    marks: Object.fromEntries(paths.map((room) => [room.path, room.mark])),
    instances: Object.fromEntries(paths.map((room) => [room.path, INSTANCE])),
    gitFiles: Object.fromEntries(
      paths
        .filter((room) => room.note === undefined)
        .map((room) => [`${room.path}::pool-prepared`, poolNoteText(noteAt(room.sha, room.at))]),
    ),
  };
}

function addOf(issue: number): WorktreeAdd {
  const name = `red-${String(issue)}`;
  return {
    kind: 'new-branch',
    path: `${ROOT}/${name}`,
    branch: `issue-${String(issue)}`,
    base: 'origin/main',
  };
}

async function claim(rig: ReturnType<typeof rigOf>, issue: number): Promise<PoolNote | undefined> {
  const take = takeRoomFor(rig.ports, rig.memory);
  const ask = { add: addOf(issue), runId: SLOT_RUN, instance: INSTANCE };
  return valueOf(await run(take(ask)));
}

async function treesOf(git: GitPort): Promise<readonly string[]> {
  return valueOf(await run(git.worktrees())).map((tree) => tree.path);
}

function readyCount(memory: PoolMemory): number {
  return [...memory.entries.values()].filter((entry) => entry.status === 'ready').length;
}

describe('pool pass: unit tests generated from this BDD description: Given a pool config, a fake git, a scripted exec and a registry in memory, When the pool pass runs again and again while claims take rooms, Then it makes one room for each pass up to the size and never more, a claim takes a ready room and the next pass fills the pool again, a room behind main is refreshed in place, a failed prepare removes only its own room and waits longer each time, a low disk makes no room, rooms that are too old or over the size go, a room that a run owns is never touched, a restart finds the rooms again, a claim with no ready room gets none, a reload of the rules and a restart keep the rooms (ZPP-01 to ZPP-17), and with the key parallel one pass fills the pool with rooms made beside each other, the claims of the last ten minutes raise the size up to maxSize, a high load, little free memory or an unread load leaves one room at a time, and a failure or a low disk ends the pass (ZPP-18 to ZPP-22), and a prepare lane that a claim needs leaves one room at a time (ZPP-23), and the rooms are made beside each other again when the machine is calm again (ZPP-24), and with mendFirst a short pool prepares its rooms with no note before it makes new ones and does not count them as filled (ZPP-25, ZPP-26), and with clone a new room copies the output of a ready room, a claim takes another room first, and a copy that fails runs every step (ZPP-27 to ZPP-30)', () => {
  it('[ZPP-01] each pass makes one room until the pool has its size, and later passes make no room and run no command (valid)', async () => {
    const rig = rigOf();
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    const calls = rig.exec.calls.length;
    for (let turn = 0; turn < 5; turn += 1) {
      expect(await rig.pass()).toStrictEqual({ action: 'none', dropped: 0 });
    }
    expect(rig.memory.entries.size).toBe(2);
    expect(await treesOf(rig.git)).toHaveLength(2);
    expect(rig.exec.calls).toHaveLength(calls);
    expect(rig.events('pool-made')).toHaveLength(2);
  });

  it('[ZPP-02] a claim takes a ready room with no install and no build, and the next pass fills the pool again (valid)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    await rig.pass();
    const calls = rig.exec.calls.length;
    expect(await claim(rig, 12)).toMatchObject({ sha: MAIN });
    expect(rig.exec.calls).toHaveLength(calls);
    expect(rig.memory.entries.size).toBe(0);
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(readyCount(rig.memory)).toBe(1);
    expect(await treesOf(rig.git)).toContain(`${ROOT}/red-12`);
    expect(rig.events('pool-taken')).toMatchObject([{ run: SLOT_RUN, rooms: 0 }]);
  });

  it('[ZPP-03] two claims at once get two rooms, and a third claim gets none and says pool-empty (valid, invalid)', async () => {
    const rig = rigOf();
    await rig.pass();
    await rig.pass();
    const got = await Promise.all([claim(rig, 1), claim(rig, 2), claim(rig, 3)]);
    expect(got.filter((note) => note !== undefined)).toHaveLength(2);
    expect(new Set(await treesOf(rig.git)).size).toBe(2);
    expect(rig.events('pool-empty')).toHaveLength(1);
  });

  it('[ZPP-04] a full pool refreshes the oldest room behind main in place, and a claim takes the room at main first (valid)', async () => {
    const rig = rigOf({
      git: {
        ...seeded([
          { at: -20, sha: OLD },
          { at: -10, sha: OLD },
        ]),
        changed: ['docs/a.md'],
      },
    });
    expect(await rig.pass()).toStrictEqual({ action: 'refreshed', dropped: 0 });
    expect(rig.events('pool-refreshed')).toMatchObject([
      { path: poolRoomPathOf(ROOT, markAt(-20)), sha: MAIN },
    ]);
    expect(await claim(rig, 12)).toMatchObject({ sha: MAIN });
    expect([...rig.memory.entries.keys()]).toStrictEqual([markAt(-10)]);
    expect(rig.git.calls.some((call) => call.method === 'addWorktree')).toBe(false);
  });

  it('[ZPP-05] a changed lockfile makes the room stale: the refresh runs the install and both builds again (invalid)', async () => {
    const rig = rigOf({
      config: { size: 1 },
      git: { ...seeded([{ at: -10, sha: OLD }]), changed: ['pnpm-lock.yaml'] },
    });
    expect(await rig.pass()).toMatchObject({ action: 'refreshed' });
    expect(rig.exec.calls).toHaveLength(4);
    expect(rig.exec.calls[0]?.args[0]).toBe('install');
  });

  it('[ZPP-06] a failing prepare removes its own room, keeps the ready room for claims and waits longer after each failure (invalid)', async () => {
    const rig = rigOf({ codes: { [INSTALL]: [0, 1, 1] } });
    await rig.pass();
    expect(await rig.pass()).toStrictEqual({ action: 'failed', dropped: 0 });
    expect(readyCount(rig.memory)).toBe(1);
    expect(await treesOf(rig.git)).toHaveLength(1);
    expect(await rig.pass()).toStrictEqual({ action: 'none', dropped: 0 });
    expect(await rig.pass(POOL_RETRY_BASE_MS)).toStrictEqual({ action: 'failed', dropped: 0 });
    expect(rig.events('pool-failed')).toMatchObject([
      { retryMs: POOL_RETRY_BASE_MS },
      { retryMs: 2 * POOL_RETRY_BASE_MS },
    ]);
    expect(await claim(rig, 12)).toBeDefined();
    expect(await rig.pass(2 * POOL_RETRY_BASE_MS)).toStrictEqual({ action: 'made', dropped: 0 });
    expect(rig.memory.failures).toBe(0);
  });

  it('[ZPP-07] a room that a failed prepare left and that git does not remove counts in the size, is never given to a claim and is said once (invalid)', async () => {
    const rig = rigOf({ config: { size: 1 }, codes: { [INSTALL]: [1] } });
    for (let turn = 0; turn < 9; turn += 1) rig.git.failNext('removeWorktree', 'busy');
    await rig.pass();
    for (let turn = 0; turn < 3; turn += 1) await rig.pass(10 * MINUTE);
    expect(await treesOf(rig.git)).toHaveLength(1);
    expect(rig.memory.entries.size).toBe(1);
    expect(await claim(rig, 12)).toBeUndefined();
    expect(rig.events('pool-kept')).toHaveLength(1);
  });

  it('[ZPP-08] a low disk makes no room and says so once, and it still refreshes the rooms that are there (invalid)', async () => {
    const empty = rigOf({ free: GB / 2 });
    expect(await empty.pass()).toStrictEqual({ action: 'held', dropped: 0 });
    await empty.pass();
    expect(empty.events('pool-held')).toStrictEqual([{ why: 'disk' }]);
    expect(empty.exec.calls).toHaveLength(0);
    const one = rigOf({ free: GB / 2, git: seeded([{ at: -10, sha: OLD }]) });
    expect(await one.pass()).toStrictEqual({ action: 'refreshed', dropped: 0 });
  });

  it('[ZPP-09] a room over the maximum age goes, rooms over the size go oldest first, and a size of 0 empties the pool (valid)', async () => {
    const rooms = seeded([
      { at: -90, sha: MAIN },
      { at: -20, sha: MAIN },
      { at: -10, sha: MAIN },
    ]);
    const over = rigOf({ git: rooms });
    expect(await over.pass()).toStrictEqual({ action: 'none', dropped: 1 });
    expect(poolPaths(over.memory).has(poolRoomPathOf(ROOT, markAt(-90)))).toBe(false);
    expect(await over.pass(ON.maxAgeMinutes * MINUTE)).toMatchObject({ dropped: 2 });
    const off = rigOf({ config: { size: 0 }, git: rooms });
    expect(await off.pass()).toStrictEqual({ action: 'none', dropped: 3 });
    expect(await treesOf(off.git)).toStrictEqual([]);
    expect(off.exec.calls).toHaveLength(0);
  });

  it('[ZPP-10] a restart finds the rooms of this runner, prepares a room with no note again, and leaves the worktree of a run and the rooms of another runner alone (valid, invalid)', async () => {
    const rooms = seeded([{ at: -10, sha: OLD, note: false }]);
    const run12 = `${ROOT}/red-12`;
    const other = poolRoomPathOf(ROOT, markAt(-50));
    const rig = rigOf({
      config: { size: 1 },
      git: {
        ...rooms,
        worktrees: [
          ...rooms.worktrees,
          { path: run12, head: OLD, branch: 'issue-12' },
          { path: other, head: OLD, branch: undefined },
        ],
        marks: { ...rooms.marks, [run12]: SLOT_RUN, [other]: markAt(-50) },
        instances: { ...rooms.instances, [run12]: INSTANCE, [other]: 'inst-b' },
      },
    });
    expect(await claim(rig, 13)).toBeUndefined();
    expect(await rig.pass()).toStrictEqual({ action: 'refreshed', dropped: 0 });
    expect(rig.exec.calls).toHaveLength(4);
    expect(readyCount(rig.memory)).toBe(1);
    expect(await treesOf(rig.git)).toEqual(expect.arrayContaining([run12, other]));
  });

  it('[ZPP-11] a room that a crash left at the path of a claim is removed and not used again (exceptional)', async () => {
    const path = `${ROOT}/red-12`;
    const rig = rigOf({
      git: {
        worktrees: [{ path, head: MAIN, branch: 'issue-12' }],
        marks: { [path]: markAt(-10) },
        instances: { [path]: INSTANCE },
      },
    });
    expect(await rig.pass()).toMatchObject({ dropped: 1 });
    expect(await treesOf(rig.git)).not.toContain(path);
  });

  it('[ZPP-12] a room whose mark became the mark of a run is forgotten and left on the disk (invalid)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    await rig.pass();
    const [path = ''] = await treesOf(rig.git);
    await run(rig.git.markWorktree(path, SLOT_RUN, INSTANCE));
    expect(await claim(rig, 12)).toBeUndefined();
    expect(rig.memory.entries.size).toBe(0);
    expect(await treesOf(rig.git)).toStrictEqual([path]);
    expect(rig.events('pool-lost')).toHaveLength(1);
  });

  it('[ZPP-13] a switch that fails gives the claim no room and keeps the room ready for the next claim (invalid)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    await rig.pass();
    rig.git.failNext('checkoutBranch', 'is checked out');
    expect(await claim(rig, 12)).toBeUndefined();
    expect(readyCount(rig.memory)).toBe(1);
    expect(await claim(rig, 13)).toBeDefined();
  });

  it('[ZPP-14] a stop while a room is made leaves it with no note, and a later pass prepares it again (exceptional)', async () => {
    const box: { memory: PoolMemory | undefined } = { memory: undefined };
    const rig = rigOf({
      config: { size: 1 },
      onCall: () => {
        for (const entry of box.memory?.entries.values() ?? []) entry.flag.aborted = true;
      },
    });
    box.memory = rig.memory;
    expect(await rig.pass()).toStrictEqual({ action: 'stopped', dropped: 0 });
    expect(await claim(rig, 12)).toBeUndefined();
    box.memory = undefined;
    expect(await rig.pass()).toStrictEqual({ action: 'refreshed', dropped: 0 });
    expect(await claim(rig, 12)).toBeDefined();
  });

  it('[ZPP-15] a fault of the runner during a make leaves no room busy, and an unknown main makes nothing (exceptional)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    const git: GitPort = {
      ...rig.git,
      addWorktree: () => op('broken-add')(async () => Promise.reject(new Error('no git'))),
    };
    const failed = await run(poolPass({ ...rig.ports, git }, rig.memory, START));
    expect(failed.kind).not.toBe('ok');
    expect([...rig.memory.entries.values()].map((entry) => entry.status)).toStrictEqual(['broken']);
    const blind = rigOf({ git: { remote: {} } });
    expect(await blind.pass()).toStrictEqual({ action: 'none', dropped: 0 });
  });

  it('[ZPP-16] a reload of the rules keeps the rooms: the new config fills the pool to its size, and a move of the clone only makes the rooms stale (valid)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    await rig.pass();
    const [kept = ''] = await treesOf(rig.git);
    const bigger: PoolPorts = { ...rig.ports, config: { ...ON, size: 2 } };
    const made = valueOf(await run(poolPass(bigger, rig.memory, rig.clock.now + MINUTE)));
    expect(made).toStrictEqual({ action: 'made', dropped: 0 });
    expect(await treesOf(rig.git)).toContain(kept);
    const git: GitPort = { ...rig.git, revParse: () => valueOp(OLD) };
    const moved = valueOf(
      await run(poolPass({ ...bigger, git }, rig.memory, rig.clock.now + 2 * MINUTE)),
    );
    expect(moved).toStrictEqual({ action: 'refreshed', dropped: 0 });
    expect(rig.memory.entries.size).toBe(2);
    expect(await treesOf(rig.git)).toContain(kept);
  });

  it('[ZPP-17] a restart with an empty memory finds the ready room of the runner before it, runs no command for it and gives it to a claim (valid)', async () => {
    const rig = rigOf({ config: { size: 1 } });
    await rig.pass();
    const calls = rig.exec.calls.length;
    const next = { ...rig, memory: newPoolMemory() };
    const first = valueOf(await run(poolPass(rig.ports, next.memory, rig.clock.now + MINUTE)));
    expect(first).toStrictEqual({ action: 'none', dropped: 0 });
    expect(rig.exec.calls).toHaveLength(calls);
    expect(await claim(next, 12)).toMatchObject({ sha: MAIN });
    expect(await treesOf(rig.git)).toStrictEqual([`${ROOT}/red-12`]);
  });

  it('[ZPP-18] with parallel 3 one pass makes all the missing rooms, three of them beside each other, each with its own mark (valid)', async () => {
    const seen: number[] = [];
    const box: { memory: PoolMemory | undefined } = { memory: undefined };
    const rig = rigOf({
      config: { size: 5, parallel: 3 },
      onCall: () => {
        const entries = [...(box.memory?.entries.values() ?? [])];
        seen.push(entries.filter((entry) => entry.status === 'busy').length);
      },
    });
    box.memory = rig.memory;
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(readyCount(rig.memory)).toBe(5);
    expect(await treesOf(rig.git)).toHaveLength(5);
    expect(Math.max(...seen)).toBe(3);
  });

  it('[ZPP-19] the claims of the last ten minutes raise the number of rooms up to maxSize and it falls back later, and no maxSize keeps the size (valid, invalid)', async () => {
    const rig = rigOf({ config: { size: 1, maxSize: 3, parallel: 4 } });
    for (let issue = 1; issue < 6; issue += 1) await claim(rig, issue);
    await rig.pass();
    expect(rig.memory.entries.size).toBe(3);
    await rig.pass(10 * MINUTE);
    await claim(rig, 7);
    await claim(rig, 8);
    await rig.pass();
    expect(rig.memory.entries.size).toBe(2);
    const plain = rigOf({ config: { size: 1, parallel: 4 } });
    for (let issue = 1; issue < 6; issue += 1) await claim(plain, issue);
    await plain.pass();
    expect(plain.memory.entries.size).toBe(1);
  });

  it('[ZPP-20] a load at the bound, little free memory and a load that cannot be read each leave one room at a time (invalid, exceptional)', async () => {
    const broken = (): number => panic(new Error('no load'));
    for (const patch of [
      { load: () => 2 },
      { load: () => 1, freeMemory: () => 0.05 },
      { load: broken },
    ]) {
      const seen: number[] = [];
      const box: { memory: PoolMemory | undefined } = { memory: undefined };
      const rig = rigOf({
        ...patch,
        config: { size: 3, parallel: 3, loadPerCore: 2, minFreeMemoryPercent: 10 },
        onCall: () => {
          seen.push(box.memory?.entries.size ?? 0);
        },
      });
      box.memory = rig.memory;
      expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
      expect(seen[0]).toBe(1);
      expect(readyCount(rig.memory)).toBe(3);
    }
  });

  it('[ZPP-21] a prepare that fails ends the pass, so the wait after a failure holds for every lane (invalid)', async () => {
    const rig = rigOf({ config: { size: 6, parallel: 2 }, codes: { [INSTALL]: [1, 1, 1] } });
    expect(await rig.pass()).toStrictEqual({ action: 'failed', dropped: 0 });
    expect(rig.events('pool-failed')).toHaveLength(2);
    expect(await rig.pass()).toStrictEqual({ action: 'none', dropped: 0 });
  });

  it('[ZPP-22] a disk that gets low during the pass ends it (exceptional)', async () => {
    const rig = rigOf({ config: { size: 4, parallel: 2 } });
    let reads = 0;
    const freeBytes = (): ReturnType<PoolPorts['freeBytes']> => {
      reads += 1;
      return valueOp(reads === 1 ? 50 * GB : GB / 2);
    };
    const done = valueOf(await run(poolPass({ ...rig.ports, freeBytes }, rig.memory, START)));
    expect(done).toStrictEqual({ action: 'held', dropped: 0 });
    expect(rig.memory.entries.size).toBe(2);
  });

  async function busyCounts(
    patch: Pick<NonNullable<Parameters<typeof rigOf>[0]>, 'load' | 'spareLane'>,
  ) {
    const seen: number[] = [];
    const box: { memory: PoolMemory | undefined } = { memory: undefined };
    const rig = rigOf({
      ...patch,
      config: { size: 4, parallel: 3, loadPerCore: 2 },
      onCall: () => {
        const entries = [...(box.memory?.entries.values() ?? [])];
        seen.push(entries.filter((entry) => entry.status === 'busy').length);
      },
    });
    box.memory = rig.memory;
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(readyCount(rig.memory)).toBe(4);
    return seen;
  }

  it('[ZPP-23] while a claim waits for a prepare lane the pool makes one room at a time, and with a free lane three (valid, invalid)', async () => {
    expect(Math.max(...(await busyCounts({ spareLane: () => false })))).toBe(1);
    expect(Math.max(...(await busyCounts({ spareLane: () => true })))).toBe(3);
  });

  it('[ZPP-24] a load that is high only at the start of the pass slows the first room and not the rest (exceptional)', async () => {
    let reads = 0;
    const load = (): number => {
      reads += 1;
      return reads === 1 ? 5 : 1;
    };
    const seen = await busyCounts({ load });
    expect(seen[0]).toBe(1);
    expect(Math.max(...seen)).toBe(3);
  });

  const BARE = [
    { at: -30, sha: OLD, note: false },
    { at: -20, sha: OLD, note: false },
  ] as const;

  it('[ZPP-25] with mendFirst a short pool prepares the rooms that a stop left with no note and makes only the rest (valid)', async () => {
    const rig = rigOf({ config: { size: 3, parallel: 4, mendFirst: true }, git: seeded(BARE) });
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(rig.events('pool-refreshed')).toHaveLength(2);
    expect(rig.events('pool-made')).toHaveLength(1);
    expect(spareRooms(rig.memory)).toBe(3);
    const full = rigOf({ config: { size: 2, parallel: 4, mendFirst: true }, git: seeded(BARE) });
    await full.pass();
    expect(spareRooms(full.memory)).toBe(2);
    expect(full.events('pool-made')).toHaveLength(0);
  });

  it('[ZPP-26] without mendFirst a short pool makes new rooms and leaves the rooms with no note as they are (invalid)', async () => {
    const rig = rigOf({ config: { size: 3, parallel: 4 }, git: seeded(BARE) });
    await rig.pass();
    expect(rig.events('pool-made')).toHaveLength(1);
    expect(spareRooms(rig.memory)).toBe(1);
  });

  const SEED = poolRoomPathOf(ROOT, markAt(-10));

  function clonable(patch: Parameters<typeof rigOf>[0] = {}) {
    const rooms = seeded([{ at: -10, sha: MAIN }]);
    const modules = createHash('sha256').update('modules').digest('hex');
    const note = poolNoteText({ ...noteAt(MAIN, -10), modules });
    return rigOf({
      ...patch,
      config: { size: 2, clone: true, ...patch.config },
      git: {
        ...rooms,
        gitFiles: { [`${SEED}::pool-prepared`]: note },
        ignored: { [SEED]: ['node_modules/', '.nx/', 'packages/core/dist/'] },
      },
    });
  }

  it('[ZPP-27] with clone a new room copies the output of the ready room and runs no install and no build (valid)', async () => {
    const rig = clonable();
    expect(await rig.pass()).toStrictEqual({ action: 'made', dropped: 0 });
    expect(rig.exec.calls.map((call) => call.command)).toStrictEqual(['/bin/sh']);
    expect(rig.exec.calls[0]?.args[1]).toBe(SEED);
    expect(rig.events('pool-made')).toMatchObject([{ ran: 0, cloned: 1 }]);
    expect(spareRooms(rig.memory)).toBe(2);
  });

  it('[ZPP-28] with no ready room to copy, and without the key clone, a new room runs its four steps (invalid)', async () => {
    const empty = rigOf({ config: { size: 1, clone: true } });
    const off = clonable({ config: { clone: false } });
    for (const rig of [empty, off]) {
      await rig.pass();
      expect(rig.exec.calls.map((call) => call.command)).not.toContain('/bin/sh');
      expect(rig.exec.calls).toHaveLength(4);
    }
  });

  it('[ZPP-29] while a room is copied a claim takes another ready room, and takes the copied one when it is the only one (valid, invalid)', async () => {
    const rig = rigOf({
      git: seeded([
        { at: -20, sha: MAIN },
        { at: -10, sha: MAIN },
      ]),
    });
    await rig.pass();
    const read = rig.memory.entries.get(markAt(-10));
    if (read !== undefined) read.readers = 1;
    await claim(rig, 12);
    expect([...rig.memory.entries.keys()]).toStrictEqual([markAt(-10)]);
    await claim(rig, 13);
    expect(rig.memory.entries.size).toBe(0);
  });

  it('[ZPP-30] a copy that fails runs every step in the new room, says no cloned and frees the room that was copied (exceptional)', async () => {
    const rig = clonable();
    const exec: Exec = (input) =>
      input.command === '/bin/sh'
        ? valueOp({ code: 1, stdout: '', stderr: 'no space' })
        : rig.exec(input);
    const ports: PoolPorts = { ...rig.ports, execFor: () => exec };
    const done = valueOf(await run(poolPass(ports, rig.memory, START)));
    expect(done).toStrictEqual({ action: 'made', dropped: 0 });
    expect(rig.exec.calls).toHaveLength(4);
    expect(rig.events('pool-made')[0]).not.toHaveProperty('cloned');
    expect(rig.memory.entries.get(markAt(-10))?.readers).toBe(0);
  });
});
