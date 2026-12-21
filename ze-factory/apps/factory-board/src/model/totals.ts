import { notImplemented } from '@better-effect/kernel';
import type { BoardComment, DayTotals, MarkedComment } from './types.ts';

export const dayTotals: (
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  now: number,
) => DayTotals = notImplemented;
