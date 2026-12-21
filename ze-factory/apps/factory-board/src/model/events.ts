import { notImplemented } from '@better-effect/kernel';
import type { BoardComment, BoardEvent, MarkedComment } from './types.ts';

export const boardEvents: (
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  now: number,
) => readonly BoardEvent[] = notImplemented;
