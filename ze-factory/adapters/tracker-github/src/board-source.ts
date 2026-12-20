import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  cacheFolder,
  fileStore,
  loadBoard,
  openCache,
  readAuthToken,
  tokenOf,
  trackerDetails,
} from '@better-effect/tools-pick';
import type { Board, Cache, Details, GhFailure } from '@better-effect/tools-pick';
import type { BoardSource } from '@better-effect/zf-ports/internal/board.ts';

export interface BoardClient {
  readonly readAuth: () => Op<string, GhFailure>;
  readonly openCache: () => Cache;
  readonly loadBoard: (
    repository: string,
    now: number,
    cache: Cache,
    token: string,
  ) => Op<Board, GhFailure>;
  readonly details: (repository: string, cache: Cache, token: string, board: Board) => Details;
}

export const GH_BOARD_CLIENT: BoardClient = Object.freeze({
  readAuth: readAuthToken,
  openCache: () => openCache(fileStore(cacheFolder()), false),
  loadBoard,
  details: trackerDetails,
});

export function pickBoardSource(
  input: {
    readonly repository: string;
    readonly env: Readonly<Record<string, string | undefined>>;
  },
  client: BoardClient = GH_BOARD_CLIENT,
): BoardSource {
  let token: string | undefined;
  let cache: Cache | undefined;
  return {
    board: (now) =>
      op<{ errors: GhFailure }>('pick-board')(async (ctx) => {
        token ??= await ctx.use(tokenOf(input.env, client.readAuth));
        cache ??= client.openCache();
        const open = cache;
        const board = await ctx.use(client.loadBoard(input.repository, now, open, token));
        return {
          board,
          details: client.details(input.repository, open, token, board),
          loads: () => open.stats(),
        };
      }),
  };
}
