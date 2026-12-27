import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { DEFAULT_ROOM_POOL, serialLock, valueOp } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, fakeLog } from '@better-effect/zf-testkit';
import { poolMarkOf, poolNoteText, poolRoomPathOf } from '@better-effect/zf-worktrees';
import type { PoolNote } from '@better-effect/zf-worktrees';
import { poolPass } from '../src/pool-pass.ts';
import type { PoolPorts } from '../src/pool-pass.ts';
import { newPoolMemory, pooledCount, spareRooms } from '../src/pool-state.ts';
import { takeRoomFor } from '../src/pool-take.ts';

const ROOT = '/main/.worktrees';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const RUN_ID = 'octo/mbp/mbp-worker-1@20261224T100000Z';
const START = Date.UTC(2026, 11, 24, 10, 0, 0);
const SECOND = 1000;
const GB = 1_000_000_000;
const SHELL = '/bin/sh';
const SEED_MARK = markAt(-10);
const SEED = poolRoomPathOf(ROOT, SEED_MARK);
const FILES = Object.fromEntries(
  Array.from({ length: 200 }, (_, at) => poolRoomPathOf(ROOT, markAt(at - 100))).flatMap((room) => [
    [`${room}/.husky/_/pre-push`, 'hook'],
    [`${room}/node_modules/.modules.yaml`, 'modules'],
  ]),
);

function markAt(second: number): string {
  return poolMarkOf('octo', 'mbp', START + second * SECOND);
}

function rigOf(
  patch: {
    readonly seeded?: boolean;
    readonly free?: number;
    readonly copyCode?: number;
    readonly prepareCode?: number;
  } = {},
) {
  const calls: ExecInput[] = [];
  let running = 0;
  let peak = 0;
  const exec: Exec = (input) =>
    op('ask-exec')(async (ctx) => {
      calls.push(input);
      running += 1;
      peak = Math.max(peak, running);
      await ctx.sleep(1);
      running -= 1;
      const code = input.command === SHELL ? patch.copyCode : patch.prepareCode;
      return { code: code ?? 0, stdout: '', stderr: '' };
    });
  const modules = createHash('sha256').update('modules').digest('hex');
  const at = new Date(START - 10 * SECOND).toISOString();
  const note = poolNoteText({ sha: MAIN, at, modules, projects: [], steps: {} });
  const git = fakeGit({
    remote: { 'origin/main': MAIN },
    ...(patch.seeded === false
      ? {}
      : {
          worktrees: [{ path: SEED, head: MAIN, branch: undefined }],
          marks: { [SEED]: SEED_MARK },
          instances: { [SEED]: INSTANCE },
          gitFiles: { [`${SEED}::pool-prepared`]: note },
          ignored: { [SEED]: ['node_modules/', '.nx/'] },
        }),
  });
  const log = fakeLog();
  const clock = { now: START };
  const ports: PoolPorts = {
    git,
    lock: serialLock(),
    files: { ...memoryFolder(FILES), list: () => valueOp([]) },
    instance: INSTANCE,
    built: [],
    log,
    now: () => clock.now,
    config: { ...DEFAULT_ROOM_POOL, size: 1, minFreeGb: 1, clone: true, cloneOnAsk: true },
    execFor: () => exec,
    login: () => 'octo',
    machine: () => 'mbp',
    root: ROOT,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    times: { stepMs: {}, attempts: 1 },
    freeBytes: () => valueOp((patch.free ?? 50) * GB),
    runDirOf: (mark) => `/main/runs/${mark}`,
  };
  const memory = newPoolMemory();
  const ask = async (issue: number, clones = true): Promise<PoolNote | undefined> => {
    const take = takeRoomFor(ports, memory, clones ? ports : undefined);
    const add = {
      kind: 'new-branch',
      path: `${ROOT}/red-${String(issue)}`,
      branch: `issue-${String(issue)}`,
      base: 'origin/main',
    } as const;
    return valueOf(await run(take({ add, runId: RUN_ID, instance: INSTANCE })));
  };
  const events = (name: string): readonly unknown[] =>
    log.events.filter((event) => event.event === name).map((event) => event.detail);
  return { ports, memory, calls, clock, git, ask, events, peak: () => peak };
}

function putSeed(rig: ReturnType<typeof rigOf>): void {
  const modules = createHash('sha256').update('modules').digest('hex');
  const at = new Date(START - 10 * SECOND).toISOString();
  rig.memory.scanned = true;
  rig.memory.entries.set(SEED_MARK, {
    mark: SEED_MARK,
    since: START - 10 * SECOND,
    flag: { aborted: false },
    path: SEED,
    status: 'ready',
    note: { sha: MAIN, at, modules, projects: [], steps: {} },
  });
}

describe('room pool, a copy for an ask: unit tests generated from this BDD description: Given a pool that holds one ready room, When claims and requests ask for rooms and the key cloneOnAsk is on, Then the last ready room stays as the seed and each ask gets its own copy of it with no install and no build, asks at the same time copy beside each other, such a copy does not count in the size of the pool, a second ready room is given away with no copy, without the key the last room goes and the next ask gets none, with no seed, a low disk or a pool that waits after a failure an ask gets none, a copy that fails prepares the room in full, a prepare that fails gives none and leaves the seed, and a seed that is read is never dropped (PASK-01 to PASK-08)', () => {
  it('[PASK-01] each ask gets a copy of the last room with no install, and the last room stays (valid)', async () => {
    const rig = rigOf();
    putSeed(rig);
    for (const issue of [1, 2, 3]) {
      expect(await rig.ask(issue)).toMatchObject({ sha: MAIN });
    }
    expect(rig.calls.map((call) => call.command)).toStrictEqual([SHELL, SHELL, SHELL]);
    expect([...rig.memory.entries.keys()]).toStrictEqual([SEED_MARK]);
    expect(rig.events('pool-empty')).toStrictEqual([]);
    expect(rig.events('pool-taken')).toMatchObject([{ forAsk: 1 }, { forAsk: 1 }, { forAsk: 1 }]);
    expect(rig.events('pool-made')[0]).toMatchObject({ ran: 0, cloned: 1, forAsk: 1 });
  });

  it('[PASK-02] asks at the same time copy beside each other, get rooms of their own and do not count in the size of the pool (valid)', async () => {
    const rig = rigOf();
    putSeed(rig);
    const asks = [1, 2, 3, 4].map(async (issue) => rig.ask(issue));
    await Promise.resolve();
    expect(pooledCount(rig.memory)).toBe(1);
    const got = await Promise.all(asks);
    expect(got.filter((note) => note !== undefined)).toHaveLength(4);
    expect(rig.peak()).toBeGreaterThan(1);
    const paths = valueOf(await run(rig.git.worktrees())).map((tree) => tree.path);
    expect(new Set(paths).size).toBe(5);
    expect(rig.memory.entries.get(SEED_MARK)?.readers).toBe(0);
  });

  it('[PASK-03] a second ready room is given away with no copy (valid)', async () => {
    const rig = rigOf();
    putSeed(rig);
    await run(
      poolPass({ ...rig.ports, config: { ...rig.ports.config, size: 2 } }, rig.memory, START),
    );
    expect(spareRooms(rig.memory)).toBe(2);
    const before = rig.calls.length;
    expect(await rig.ask(1)).toBeDefined();
    expect(rig.calls).toHaveLength(before);
    expect(spareRooms(rig.memory)).toBe(1);
  });

  it('[PASK-04] without the key the last room goes, and the next ask gets none and says pool-empty (invalid)', async () => {
    const rig = rigOf();
    putSeed(rig);
    expect(await rig.ask(1, false)).toBeDefined();
    expect(await rig.ask(2, false)).toBeUndefined();
    expect(rig.calls).toStrictEqual([]);
    expect(rig.events('pool-empty')).toHaveLength(1);
  });

  it('[PASK-05] with no seed, with a low disk and while the pool waits after a failure an ask gets none and runs nothing (invalid, exceptional)', async () => {
    const bare = rigOf({ seeded: false });
    const low = rigOf({ free: 0.5 });
    putSeed(low);
    const failing = rigOf();
    putSeed(failing);
    failing.memory.retryAt = START + SECOND;
    for (const rig of [bare, low, failing]) {
      expect(await rig.ask(1)).toBeUndefined();
      expect(rig.calls).toStrictEqual([]);
      expect(rig.events('pool-empty')).toHaveLength(1);
    }
    expect(spareRooms(low.memory)).toBe(1);
  });

  it('[PASK-06] a copy that fails prepares the room in full for the ask (exceptional)', async () => {
    const rig = rigOf({ copyCode: 1 });
    putSeed(rig);
    expect(await rig.ask(1)).toMatchObject({ sha: MAIN });
    expect(rig.calls.map((call) => call.command)).toStrictEqual([
      SHELL,
      'pnpm',
      'pnpm',
      'pnpm',
      'pnpm',
    ]);
  });

  it('[PASK-07] a prepare that fails too gives none, drops only its own room and leaves the seed (exceptional)', async () => {
    const rig = rigOf({ copyCode: 1, prepareCode: 1 });
    putSeed(rig);
    expect(await rig.ask(1)).toBeUndefined();
    expect([...rig.memory.entries.keys()]).toStrictEqual([SEED_MARK]);
    expect(rig.memory.entries.get(SEED_MARK)?.status).toBe('ready');
    expect(rig.memory.retryAt).toBeGreaterThan(START);
    expect(rig.events('pool-empty')).toHaveLength(1);
  });

  it('[PASK-08] a pass drops no room that is read, also when it is too old, and drops it when the copy has ended (exceptional)', async () => {
    const rig = rigOf();
    putSeed(rig);
    const seed = rig.memory.entries.get(SEED_MARK);
    if (seed !== undefined) seed.readers = 1;
    const ports = { ...rig.ports, config: { ...rig.ports.config, maxAgeMinutes: 0 } };
    await run(poolPass(ports, rig.memory, START));
    expect(rig.memory.entries.has(SEED_MARK)).toBe(true);
    if (seed !== undefined) seed.readers = 0;
    await run(poolPass(ports, rig.memory, START));
    expect(rig.memory.entries.has(SEED_MARK)).toBe(false);
  });
});
