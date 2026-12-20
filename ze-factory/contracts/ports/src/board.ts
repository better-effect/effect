import type { Op } from '@better-effect/kernel';
import type { Board, Details, GhFailure } from '@better-effect/tools-pick';

export interface BoardRead {
  readonly board: Board;
  readonly details: Details;
  readonly loads?: () => { readonly hits: number; readonly calls: number };
}

export interface BoardSource {
  readonly board: (now: number) => Op<BoardRead, GhFailure>;
}
