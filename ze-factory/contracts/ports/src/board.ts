import type { Op } from '@better-effect/kernel';
import type { Board, BoardFailure, Details } from '@better-effect/zf-model';

export interface BoardRead {
  readonly board: Board;
  readonly details: Details;
  readonly loads?: () => { readonly hits: number; readonly calls: number };
}

export interface BoardAsk {
  readonly maxAgeMs?: number;
}

export interface BoardSource {
  readonly board: (now: number, ask?: BoardAsk) => Op<BoardRead, BoardFailure>;
}
