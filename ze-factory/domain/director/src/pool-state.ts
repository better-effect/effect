import type { Task } from '@better-effect/kernel';
import type { RoomPoolConfig } from '@better-effect/zf-model';
import type { PoolNote } from '@better-effect/zf-worktrees';

export const POOL_ASKS_MS = 600_000;

export interface PoolEntry {
  readonly mark: string;
  readonly since: number;
  readonly flag: { aborted: boolean };
  path: string;
  status: 'ready' | 'busy' | 'broken';
  note: PoolNote | undefined;
  readers?: number;
  forAsk?: boolean;
}
export interface PoolMemory {
  readonly entries: Map<string, PoolEntry>;
  scanned: boolean;
  lastPassAt: number | undefined;
  heldWhy: string | undefined;
  failures: number;
  retryAt: number;
  readonly asks: number[];
  task: Task<void, never> | undefined;
}
export interface PoolReport {
  readonly action: 'none' | 'made' | 'refreshed' | 'failed' | 'held' | 'stopped';
  readonly dropped: number;
}

export function newPoolMemory(): PoolMemory {
  return {
    entries: new Map(),
    scanned: false,
    lastPassAt: undefined,
    heldWhy: undefined,
    failures: 0,
    retryAt: 0,
    asks: [],
    task: undefined,
  };
}

export function noteAsk(memory: PoolMemory, now: number): void {
  const old = memory.asks.filter((at) => now - at >= POOL_ASKS_MS).length;
  memory.asks.splice(0, old);
  memory.asks.push(now);
}

export function poolTargetOf(
  memory: PoolMemory,
  config: Pick<RoomPoolConfig, 'size' | 'maxSize'>,
  now: number,
): number {
  const { size, maxSize = size } = config;
  const asked = memory.asks.filter((at) => now - at < POOL_ASKS_MS).length;
  return size <= 0 ? 0 : Math.max(size, Math.min(asked, maxSize));
}

export function pooledCount(memory: PoolMemory): number {
  return [...memory.entries.values()].filter((entry) => entry.forAsk !== true).length;
}

export function isRead(entry: PoolEntry): boolean {
  return (entry.readers ?? 0) > 0;
}

export function poolPaths(memory: PoolMemory): ReadonlySet<string> {
  return new Set([...memory.entries.values()].map((entry) => entry.path));
}

export function spareRooms(memory: PoolMemory): number {
  return [...memory.entries.values()].filter(
    (entry) => entry.status === 'ready' && entry.note !== undefined,
  ).length;
}

export function bareRooms(memory: PoolMemory): readonly PoolEntry[] {
  return [...memory.entries.values()].filter(
    (entry) => entry.status === 'ready' && entry.note === undefined,
  );
}

export function seedRoomOf(memory: PoolMemory, main: string | undefined): PoolEntry | undefined {
  const rooms = [...memory.entries.values()].filter(
    (entry) => entry.status === 'ready' && entry.note !== undefined && entry.forAsk !== true,
  );
  const newest = rooms.toSorted((left, right) => right.since - left.since);
  return newest.find((entry) => entry.note?.sha === main) ?? newest[0];
}

export function abortPool(memory: PoolMemory): void {
  for (const entry of memory.entries.values()) entry.flag.aborted = true;
}
