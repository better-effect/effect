import { notImplemented } from '@better-effect/kernel';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import type { NotedKey } from './failed-run.ts';
import type { RunNote } from './run-notes.ts';

export const CAUSE_PULLS = 3;
export const CAUSE_WINDOW_MS = 86_400_000;
export const CAUSE_FRESH_MS = 7_200_000;
export const KEYS_PER_CAUSE = 100;

export interface Counted {
  readonly run: MergeGroupRun;
  readonly keys: readonly NotedKey[];
}

export interface RunsInput {
  readonly runs: readonly MergeGroupRun[];
  readonly notes: ReadonlyMap<number, RunNote>;
  readonly now: number;
}

export interface CauseInput {
  readonly counted: readonly Counted[];
  readonly known: ReadonlyMap<string, number>;
  readonly repaired: ReadonlyMap<string, number>;
  readonly now: number;
}

export interface SharedCause {
  readonly issue: number | undefined;
  readonly main: NotedKey;
  readonly keys: readonly NotedKey[];
  readonly runs: readonly number[];
  readonly pulls: readonly number[];
}

export const countedRunsOf: (input: RunsInput) => readonly Counted[] = () => notImplemented();

export const sharedCausesOf: (input: CauseInput) => readonly SharedCause[] = () => notImplemented();
