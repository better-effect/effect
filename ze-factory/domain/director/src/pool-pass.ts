import { op } from '@better-effect/kernel';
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
import type { PoolDeps, PoolRoomInput, PoolRoomMade } from '@better-effect/zf-worktrees';
import { say } from './ahead-pass.ts';
import type { BackgroundPlace } from './background-place.ts';
import type { PoolEntry, PoolMemory, PoolReport } from './pool-state.ts';

const MS_PER_MINUTE = 60_000;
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
    .filter((entry) => entry.status === 'ready')
    .toSorted((left, right) => left.since - right.since);
}

function doomed(ports: PoolPorts, memory: PoolMemory, now: number): ReadonlyMap<PoolEntry, string> {
  const { size, maxAgeMinutes } = ports.config;
  const out = new Map<PoolEntry, string>();
  for (const entry of memory.entries.values()) {
    if (entry.status === 'broken') out.set(entry, 'it is not usable');
    if (entry.status === 'ready' && now - entry.since > maxAgeMinutes * MS_PER_MINUTE) {
      out.set(entry, 'too old');
    }
  }
  const fresh = ready(memory).filter((entry) => !out.has(entry));
  const surplus = Math.max(0, memory.entries.size - out.size - size);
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

function guarded(
  ports: PoolPorts,
  memory: PoolMemory,
  input: {
    readonly entry: PoolEntry;
    readonly fresh: boolean;
    readonly work: Op<PoolRoomMade, StateError>;
  },
): Op<PoolReport['action'], StateError> {
  const { entry, fresh, work } = input;
  return op<{ errors: StateError }>('pool-guarded')(async (ctx) => {
    const started = ports.now();
    try {
      const made = await ctx.use(work);
      return await ctx.use(settledRoom(ports, memory, { entry, made, fresh, started }));
    } finally {
      if (entry.status === 'busy') entry.status = 'broken';
    }
  });
}

function makeOne(
  ports: PoolPorts,
  memory: PoolMemory,
  now: number,
): Op<PoolReport['action'], StateError> {
  const mark = poolMarkOf(ports.login(), ports.machine(), now);
  const entry: PoolEntry = {
    mark,
    since: now,
    flag: { aborted: false },
    path: poolRoomPathOf(ports.root, mark),
    status: 'busy',
    note: undefined,
  };
  memory.entries.set(mark, entry);
  const work = makePoolRoom(depsOf(ports, entry), inputOf(ports, entry));
  return guarded(ports, memory, { entry, fresh: true, work });
}

function refreshOne(
  ports: PoolPorts,
  memory: PoolMemory,
  main: string,
): Op<PoolReport['action'], StateError> {
  return op<{ errors: StateError }>('pool-refresh-one')(async (ctx) => {
    const stale = ready(memory).filter((entry) => entry.note?.sha !== main);
    const entry = stale.find((each) => each.note === undefined) ?? stale[0];
    if (entry === undefined) return 'none';
    const { note } = entry;
    entry.status = 'busy';
    entry.flag.aborted = false;
    const work = refreshPoolRoom(depsOf(ports, entry), inputOf(ports, entry), { note, main });
    return ctx.use(guarded(ports, memory, { entry, fresh: false, work }));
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
    const short = memory.entries.size < ports.config.size;
    if (short && !(await ctx.use(diskLow(ports, memory)))) {
      return { action: await ctx.use(makeOne(ports, memory, now)), dropped };
    }
    const action = await ctx.use(refreshOne(ports, memory, main.value));
    return { action: action === 'none' && short ? 'held' : action, dropped };
  });
}
