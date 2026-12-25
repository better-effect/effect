import type { Task } from '@better-effect/kernel';
import type { WorkState } from '@better-effect/zf-model';
import type { OrderKit } from '@better-effect/zf-work-order';

export interface ReadyEntry {
  readonly issue: number;
  readonly state: WorkState;
  readonly since: number;
  readonly cells: OrderKit['cells'];
  readonly flag: { aborted: boolean };
  pull: { readonly number: number; readonly headSha: string } | undefined;
  main: string | undefined;
  filledAt: number;
  filling: boolean;
  ready: boolean;
}

export interface ReadyMemory {
  readonly entries: Map<number, ReadyEntry>;
  readonly skipUntil: Map<number, number>;
  asked: boolean;
  dry: boolean;
  boardAt: number | undefined;
  heldUntil: number;
  heldWhy: string | undefined;
  lastPassAt: number | undefined;
  task: Task<void, never> | undefined;
}

export interface ReadyReport {
  readonly made: number;
  readonly refreshed: number;
  readonly dropped: number;
  readonly level: number;
}

export function newReadyMemory(): ReadyMemory {
  return {
    entries: new Map(),
    skipUntil: new Map(),
    asked: false,
    dry: false,
    boardAt: undefined,
    heldUntil: 0,
    heldWhy: undefined,
    lastPassAt: undefined,
    task: undefined,
  };
}

export function levelOf(memory: ReadyMemory): number {
  return [...memory.entries.values()].filter((entry) => entry.ready).length;
}

export function abortReady(memory: ReadyMemory): void {
  for (const entry of memory.entries.values()) entry.flag.aborted = true;
  memory.entries.clear();
}
