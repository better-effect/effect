import type { Task } from '@better-effect/kernel';
import { DEFAULT_PREPARE_AHEAD, DEFAULT_READY_BUFFER } from '@better-effect/zf-model';
import type { AheadState, DirectorConfig, PrepareAheadConfig } from '@better-effect/zf-model';
import type { PoolNote } from '@better-effect/zf-worktrees';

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
  room?: PoolNote | undefined;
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

export interface AheadPlan {
  readonly config: PrepareAheadConfig;
  readonly parallel: number;
  readonly fromPool: boolean;
}

export function aheadPlanOf(
  config: Pick<DirectorConfig, 'prepareAhead' | 'readyBuffer'>,
): AheadPlan {
  const { prepareAhead = DEFAULT_PREPARE_AHEAD, readyBuffer = DEFAULT_READY_BUFFER } = config;
  const trees = readyBuffer.size > 0 ? readyBuffer.trees : 0;
  return trees > prepareAhead.count
    ? {
        config: { ...prepareAhead, count: trees },
        parallel: readyBuffer.parallel,
        fromPool: true,
      }
    : { config: prepareAhead, parallel: 1, fromPool: false };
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
