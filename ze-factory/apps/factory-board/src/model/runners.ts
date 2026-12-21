import { notImplemented } from '@better-effect/kernel';
import type { BoardComment, IssueFacts, MarkedComment, RunnerCard } from './types.ts';

export const runnerCards: (
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  issues: readonly IssueFacts[],
  now: number,
) => readonly RunnerCard[] = notImplemented;
