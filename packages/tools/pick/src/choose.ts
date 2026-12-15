import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board, Details, Pick, Worker } from './model.ts';

export const choose: (
  board: Board,
  worker: Worker,
  details: Details,
  limit?: number,
) => Op<readonly Pick[]> = notImplemented;
