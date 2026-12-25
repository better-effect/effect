import type { Op } from '@better-effect/kernel';
import type { Board, BoardFailure, Details } from '@better-effect/zf-model';

export interface BoardRead {
  readonly board: Board;
  readonly details: Details;
  readonly loads?: () => { readonly hits: number; readonly calls: number };
}

export interface BoardSource {
  readonly board: (now: number) => Op<BoardRead, BoardFailure>;
}
