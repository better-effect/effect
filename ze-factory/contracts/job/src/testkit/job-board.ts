import { notImplemented } from '@better-effect/kernel';
import type { Blocker, BoardIssue, BoardPull } from '@better-effect/zf-model';
import type { BoardSource } from '@better-effect/zf-ports';

export interface BoardKit {
  issues: readonly BoardIssue[];
  pulls: readonly BoardPull[];
  readonly blockers: Map<number, readonly Blocker[]>;
  failure: string | undefined;
  claimRefs: readonly string[];
  reads: number;
}

export const boardKit: (issues?: readonly BoardIssue[]) => BoardKit = notImplemented;

export const boardIssue: (
  number: number,
  labels: readonly string[],
  over?: Partial<BoardIssue>,
) => BoardIssue = notImplemented;

export const boardPull: (number: number, issue: number) => BoardPull = notImplemented;

export const kitBoard: (kit: BoardKit) => BoardSource['board'] = notImplemented;
