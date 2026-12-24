import type { Task } from '@better-effect/kernel';
import type { AheadState } from '@better-effect/zf-model';

export type AheadStatus = 'making' | 'ready' | 'adopting';

export interface AheadEntry {
  readonly issue: number;
  readonly state: AheadState;
  readonly branch: string;
  readonly mark: string;
  readonly since: number;
  status: AheadStatus;
  path: string | undefined;
  sha: string | undefined;
  urgent: boolean;
  readonly flag: { aborted: boolean };
}

export interface AheadMemory {
  readonly entries: Map<number, AheadEntry>;
  readonly skipUntil: Map<number, number>;
  scanned: boolean;
  lastPassAt: number | undefined;
  heldWhy: string | undefined;
  task: Task<void, never> | undefined;
}

export interface AheadReport {
  readonly made: number;
  readonly dropped: number;
  readonly held: string | undefined;
}

export function newAheadMemory(): AheadMemory {
  return {
    entries: new Map(),
    skipUntil: new Map(),
    scanned: false,
    lastPassAt: undefined,
    heldWhy: undefined,
    task: undefined,
  };
}

export function aheadPaths(memory: AheadMemory): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const entry of memory.entries.values()) {
    if (entry.path !== undefined) paths.add(entry.path);
  }
  return paths;
}

export function isStateOf(value: string): value is AheadState {
  return value === 'red' || value === 'green';
}
