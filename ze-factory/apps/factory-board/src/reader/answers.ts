import { notImplemented } from '@better-effect/kernel';
import type { BoardComment } from '../model/types.ts';

export const mergeComments: (
  held: readonly BoardComment[],
  fresh: readonly BoardComment[],
  sweepLog: number,
  now: number,
) => readonly BoardComment[] = notImplemented;
