import { notImplemented } from '@better-effect/kernel';
import type { IssueFacts, MarkedComment, PullFacts, PullRow } from './types.ts';

export const pullRows: (
  pulls: readonly PullFacts[],
  issues: readonly IssueFacts[],
  marked: readonly MarkedComment[],
  now: number,
) => readonly PullRow[] = notImplemented;
