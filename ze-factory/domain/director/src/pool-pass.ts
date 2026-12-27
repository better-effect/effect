import { all } from '@better-effect/core';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { RoomPoolConfig, SerialLock, StateError } from '@better-effect/zf-model';
import type { Exec, GitPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import {
  MAIN_REF,
  dropAhead,
  makePoolRoom,
  poolMarkOf,
  poolRoomPathOf,
  refreshPoolRoom,
  scanPool,
} from '@better-effect/zf-worktrees';
import type { PoolDeps, PoolRoomInput, PoolRoomMade, PoolSeed } from '@better-effect/zf-worktrees';
import { say } from './ahead-pass.ts';
import type { BackgroundPlace } from './background-place.ts';
import { bareRooms, isRead, pooledCount, poolTargetOf, seedRoomOf } from './pool-state.ts';
import type { PoolEntry, PoolMemory, PoolReport } from './pool-state.ts';

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const FULL_PERCENT = 100;
const BYTES_PER_GB = 1_000_000_000;
export const POOL_RETRY_BASE_MS = 60_000;
export const POOL_RETRY_MAX_MS = 1_800_000;

export interface PoolTakePorts {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly files: RunFiles;
  readonly instance: string;
  readonly built: readonly string[];
  readonly log: Log;
  readonly now: () => number;
}
export interface PoolPorts extends PoolTakePorts, BackgroundPlace {
  readonly config: RoomPoolConfig;
  readonly execFor: (entry: PoolEntry) => Exec;
  readonly load?: () => number;
  readonly freeMemory?: () => number;
  readonly spareLane?: () => boolean;
}

function stillOurs(ports: PoolTakePorts, entry: PoolEntry): Op<boolean> {
  return op('pool-still-ours')(async (ctx) => {
    const trees = await ctx.use(attemptGit(ports.git.worktrees()));
    if (!trees.ok) return true;
    if (!trees.value.some((tree) => tree.path === entry.path)) return false;
    const mark = await ctx.use(attemptGit(ports.git.readWorktreeMark(entry.path)));
    return !mark.ok || mark.value === entry.mark;
  });
}

export function dropRoom(
  ports: PoolTakePorts,
  memory: PoolMemory,
  input: { readonly entry: PoolEntry; readonly why: string },
): Op<boolean, StateError> {
  const { entry, why } = input;
  return op<{ errors: StateError }>('pool-drop-room')(async (ctx) => {
    const told = entry.status === 'broken';
    entry.status = 'broken';
    entry.note = undefined;
    const { path, mark } = entry;
    const dropped = await ctx.use(
      dropAhead(ports.git, ports.lock, { path, mark, instance: ports.instance }),
    );
    if (dropped.kind === 'removed') {
      memory.entries.delete(mark);
      say(ports, 'pool-dropped', { path, why });
      return true;
    }
    if (!(await ctx.use(stillOurs(ports, entry)))) {
      memory.entries.delete(mark);
      say(ports, 'pool-lost', { path, why: dropped.reason });
      return false;
    }
    if (!told) say(ports, 'pool-kept', { path, why: dropped.reason });
    return false;
  });
}

function scanOnce(ports: PoolPorts, memory: PoolMemory, now: number): Op<void> {
  return op('pool-scan-once')(async (ctx) => {
    if (memory.scanned) return;
    memory.scanned = true;
    const owner = `${ports.login()}/${ports.machine()}/`;
    const { root, instance } = ports;
    for (const room of await ctx.use(scanPool(ports.git, { root, owner, instance }))) {
      const { path, mark, note, inPool } = room;
      const at = Date.parse(note?.at ?? '');
      memory.entries.set(mark, {
        mark,
        since: Number.isNaN(at) ? now : at,
        flag: { aborted: false },
        path,
        status: inPool ? 'ready' : 'broken',
        note,
      });
    }
  });
}

function ready(memory: PoolMemory): readonly PoolEntry[] {
  return [...memory.entries.values()]
    .filter((entry) => entry.status === 'ready' && entry.forAsk !== true)
    .toSorted((left, right) => left.since - right.since);
}

function heldAsSeed(ports: PoolPorts, entry: PoolEntry): boolean {
  return ports.config.cloneOnAsk === true && isRead(entry);
}

function doomed(ports: PoolPorts, memory: PoolMemory, now: number): ReadonlyMap<PoolEntry, string> {
  const { size, maxSize = size, maxAgeMinutes } = ports.config;
  const most = size <= 0 ? 0 : Math.max(size, maxSize);
  const out = new Map<PoolEntry, string>();
  for (const entry of memory.entries.values()) {
    if (heldAsSeed(ports, entry)) continue;
    if (entry.status === 'broken') out.set(entry, 'it is not usable');
    if (entry.status === 'ready' && now - entry.since > maxAgeMinutes * MS_PER_MINUTE) {
      out.set(entry, 'too old');
    }
  }
  const fresh = ready(memory).filter((entry) => !out.has(entry) && !heldAsSeed(ports, entry));
  const surplus = Math.max(0, pooledCount(memory) - out.size - most);
  for (const entry of fresh.slice(0, surplus)) out.set(entry, 'the pool is over its size');
  return out;
}

function sweep(ports: PoolPorts, memory: PoolMemory, now: number): Op<number, StateError> {
  return op<{ errors: StateError }>('pool-sweep')(async (ctx) => {
    let dropped = 0;
    for (const [entry, why] of doomed(ports, memory, now)) {
      if (entry.status === 'busy') continue;
      dropped += (await ctx.use(dropRoom(ports, memory, { entry, why }))) ? 1 : 0;
    }
    return dropped;
  });
}

function diskLow(ports: PoolPorts, memory: PoolMemory): Op<boolean> {
  return op('pool-disk-low')(async (ctx) => {
    const free = await ctx.use(ports.freeBytes());
    const low = free !== undefined && free < ports.config.minFreeGb * BYTES_PER_GB;
    const why = low ? 'disk' : undefined;
    if (why !== undefined && memory.heldWhy !== why) say(ports, 'pool-held', { why });
    memory.heldWhy = why;
    return low;
  });
}

function inputOf(ports: PoolPorts, entry: PoolEntry): PoolRoomInput {
  return {
    path: entry.path,
    mark: entry.mark,
    instance: ports.instance,
    mainClone: ports.mainClone,
    nxCacheFolder: ports.nxCacheFolder,
    runDir: ports.runDirOf(entry.mark),
    signal: entry.flag,
    times: ports.times,
    at: new Date(entry.since).toISOString(),
  };
}

function settledRoom(
  ports: PoolPorts,
  memory: PoolMemory,
  input: {
    readonly entry: PoolEntry;
    readonly made: PoolRoomMade;
    readonly fresh: boolean;
    readonly started: number;
  },
): Op<PoolReport['action'], StateError> {
  const { entry, made, fresh, started } = input;
  return op<{ errors: StateError }>('pool-settled-room')(async (ctx) => {
    if (made.kind === 'stopped') {
      entry.note = undefined;
      entry.status = 'ready';
      return 'stopped';
    }
    const now = ports.now();
    if (made.kind === 'failed') {
      memory.failures += 1;
      const wait = Math.min(POOL_RETRY_BASE_MS * 2 ** (memory.failures - 1), POOL_RETRY_MAX_MS);
      memory.retryAt = now + wait;
      say(ports, 'pool-failed', { path: entry.path, why: made.why, retryMs: wait });
      await ctx.use(dropRoom(ports, memory, { entry, why: 'its prepare failed' }));
      return 'failed';
    }
    memory.failures = 0;
    entry.note = made.note;
    entry.status = 'ready';
    say(ports, fresh ? 'pool-made' : 'pool-refreshed', {
      path: entry.path,
      sha: made.note.sha,
      ran: made.ran,
      ...(made.cloned === undefined ? {} : { cloned: 1 }),
      ...(entry.forAsk === true ? { forAsk: 1 } : {}),
      ms: now - started,
      rooms: memory.entries.size,
    });
    return fresh ? 'made' : 'refreshed';
  });
}

function depsOf(ports: PoolPorts, entry: PoolEntry): PoolDeps {
  const { git, lock, files } = ports;
  return { git, lock, files, exec: ports.execFor(entry) };
}

function seedOf(entry: PoolEntry | undefined): PoolSeed | undefined {
  if (entry?.note === undefined) return undefined;
  return { path: entry.path, note: entry.note };
}

function guarded(
  ports: PoolPorts,
  memory: PoolMemory,
  input: {
    readonly entry: PoolEntry;
    readonly fresh: boolean;
    readonly main: string;
    readonly work: (seed: PoolSeed | undefined) => Op<PoolRoomMade, StateError>;
  },
): Op<PoolReport['action'], StateError> {
  const { entry, fresh, main, work } = input;
  return op<{ errors: StateError }>('pool-guarded')(async (ctx) => {
    const started = ports.now();
    const seed = ports.config.clone === true ? seedRoomOf(memory, main) : undefined;
    if (seed !== undefined) seed.readers = (seed.readers ?? 0) + 1;
    try {
      const made = await ctx.use(work(seedOf(seed)));
      return await ctx.use(settledRoom(ports, memory, { entry, made, fresh, started }));
    } finally {
      if (seed !== undefined) seed.readers = (seed.readers ?? 1) - 1;
      if (entry.status === 'busy') entry.status = 'broken';
    }
  });
}

function freshMark(
  ports: PoolPorts,
  memory: PoolMemory,
  now: number,
): { readonly mark: string; readonly since: number } {
  let since = now;
  let mark = poolMarkOf(ports.login(), ports.machine(), since);
  while (memory.entries.has(mark)) {
    since += MS_PER_SECOND;
    mark = poolMarkOf(ports.login(), ports.machine(), since);
  }
  return { mark, since };
}

function isCalm(ports: PoolPorts): boolean {
  const { loadPerCore = Infinity, minFreeMemoryPercent = 0 } = ports.config;
  const read = settleSync(
    () =>
      ports.spareLane?.() !== false &&
      (ports.load?.() ?? 0) < loadPerCore &&
      (ports.freeMemory?.() ?? 1) * FULL_PERCENT >= minFreeMemoryPercent,
  );
  return read.kind === 'ok' && read.value;
}

const ENDS_PASS: readonly PoolReport['action'][] = Object.freeze(['failed', 'held', 'stopped']);

function bareOf(ports: PoolPorts, memory: PoolMemory): readonly PoolEntry[] {
  return ports.config.mendFirst === true ? bareRooms(memory) : [];
}

function makeMany(
  ports: PoolPorts,
  memory: PoolMemory,
  input: { readonly now: number; readonly main: string },
): Op<PoolReport['action'], StateError> {
  const { now, main } = input;
  const { config } = ports;
  const { parallel = 1 } = config;
  const target = (): number => poolTargetOf(memory, config, ports.now());
  let left = parallel === 1 ? 1 : target();
  const mayMake = (): boolean =>
    left > 0 &&
    pooledCount(memory) - bareOf(ports, memory).length < target() &&
    ports.now() >= memory.retryAt;
  const batch = (): readonly Op<PoolReport['action'], StateError>[] => {
    const rooms: Op<PoolReport['action'], StateError>[] = [];
    while (rooms.length < parallel && mayMake() && (rooms.length === 0 || isCalm(ports))) {
      left -= 1;
      const [bare] = bareOf(ports, memory);
      rooms.push(
        bare === undefined
          ? makeOne(ports, memory, { now: Math.max(now, ports.now()), main })
          : refreshRoom(ports, memory, { entry: bare, main }),
      );
    }
    return rooms;
  };
  return op<{ errors: StateError }>('pool-make-many')(async (ctx) => {
    while (mayMake()) {
      const ended = await ctx.use(all(batch()));
      const last = ended.find((action) => ENDS_PASS.includes(action));
      if (last !== undefined) return last;
      if (mayMake() && (await ctx.use(diskLow(ports, memory)))) return 'held';
    }
    return 'made';
  });
}

function makeOne(
  ports: PoolPorts,
  memory: PoolMemory,
  input: { readonly now: number; readonly main: string; readonly entry?: PoolEntry },
): Op<PoolReport['action'], StateError> {
  const { now, main } = input;
  const entry = input.entry ?? newRoom(ports, memory, now);
  const work = (seed: PoolSeed | undefined): Op<PoolRoomMade, StateError> =>
    makePoolRoom(depsOf(ports, entry), { ...inputOf(ports, entry), seed });
  return guarded(ports, memory, { entry, fresh: true, main, work });
}

function newRoom(ports: PoolPorts, memory: PoolMemory, now: number): PoolEntry {
  const { mark, since } = freshMark(ports, memory, now);
  const entry: PoolEntry = {
    mark,
    since,
    flag: { aborted: false },
    path: poolRoomPathOf(ports.root, mark),
    status: 'busy',
    note: undefined,
  };
  memory.entries.set(mark, entry);
  return entry;
}

export function makeRoomForAsk(
  ports: PoolPorts,
  memory: PoolMemory,
  main: string,
): Op<PoolEntry | undefined, StateError> {
  return op<{ errors: StateError }>('pool-make-for-ask')(async (ctx) => {
    const now = ports.now();
    if (now < memory.retryAt || (await ctx.use(diskLow(ports, memory)))) return undefined;
    if (seedRoomOf(memory, main) === undefined) return undefined;
    const entry = newRoom(ports, memory, now);
    entry.forAsk = true;
    const action = await ctx.use(makeOne(ports, memory, { now, main, entry }));
    if (action === 'made') return entry;
    entry.forAsk = false;
    return undefined;
  });
}

function refreshRoom(
  ports: PoolPorts,
  memory: PoolMemory,
  input: { readonly entry: PoolEntry; readonly main: string },
): Op<PoolReport['action'], StateError> {
  const { entry, main } = input;
  const { note } = entry;
  entry.status = 'busy';
  entry.flag.aborted = false;
  const work = (seed: PoolSeed | undefined): Op<PoolRoomMade, StateError> =>
    refreshPoolRoom(depsOf(ports, entry), { ...inputOf(ports, entry), seed }, { note, main });
  return guarded(ports, memory, { entry, fresh: false, main, work });
}

function refreshOne(
  ports: PoolPorts,
  memory: PoolMemory,
  main: string,
): Op<PoolReport['action'], StateError> {
  return op<{ errors: StateError }>('pool-refresh-one')(async (ctx) => {
    const stale = ready(memory).filter(
      (entry) => entry.note?.sha !== main && !heldAsSeed(ports, entry),
    );
    const entry = stale.find((each) => each.note === undefined) ?? stale[0];
    if (entry === undefined) return 'none';
    return ctx.use(refreshRoom(ports, memory, { entry, main }));
  });
}

export function poolPass(
  ports: PoolPorts,
  memory: PoolMemory,
  now: number,
): Op<PoolReport, StateError> {
  return op<{ errors: StateError }>('pool-pass')(async (ctx) => {
    await ctx.use(scanOnce(ports, memory, now));
    const dropped = await ctx.use(sweep(ports, memory, now));
    if (ports.config.size <= 0 || now < memory.retryAt) return { action: 'none', dropped };
    const main = await ctx.use(attemptGit(ports.git.revParse(MAIN_REF)));
    if (!main.ok || main.value === undefined) return { action: 'none', dropped };
    const usable = pooledCount(memory) - bareOf(ports, memory).length;
    const short = usable < poolTargetOf(memory, ports.config, now);
    if (short && !(await ctx.use(diskLow(ports, memory)))) {
      return { action: await ctx.use(makeMany(ports, memory, { now, main: main.value })), dropped };
    }
    const action = await ctx.use(refreshOne(ports, memory, main.value));
    return { action: action === 'none' && short ? 'held' : action, dropped };
  });
}
