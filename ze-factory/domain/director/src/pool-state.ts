import type { Task } from '@better-effect/kernel';
import type { PoolNote } from '@better-effect/zf-worktrees';

export interface PoolEntry {
  readonly mark: string;
  readonly since: number;
  readonly flag: { aborted: boolean };
  path: string;
  status: 'ready' | 'busy' | 'broken';
  note: PoolNote | undefined;
}
export interface PoolMemory {
  readonly entries: Map<string, PoolEntry>;
  scanned: boolean;
  lastPassAt: number | undefined;
  heldWhy: string | undefined;
  failures: number;
  retryAt: number;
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
    task: undefined,
  };
}

export function poolPaths(memory: PoolMemory): ReadonlySet<string> {
  return new Set([...memory.entries.values()].map((entry) => entry.path));
}

export function spareRooms(memory: PoolMemory): number {
  return [...memory.entries.values()].filter(
    (entry) => entry.status === 'ready' && entry.note !== undefined,
  ).length;
}

export function abortPool(memory: PoolMemory): void {
  for (const entry of memory.entries.values()) entry.flag.aborted = true;
}
