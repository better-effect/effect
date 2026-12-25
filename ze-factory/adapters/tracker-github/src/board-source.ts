import { mapError } from '@better-effect/core';
import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  cacheFolder,
  fileStore,
  loadBoard,
  openCache,
  PickError,
  readAuthToken,
  tokenOf,
  trackerDetails,
} from '@better-effect/tools-pick';
import type { AuthorTrust, Board, Cache, Details, GhFailure } from '@better-effect/tools-pick';
import type { ActsFor, TrackerError } from '@better-effect/zf-model';
import type { BoardSource } from '@better-effect/zf-ports';

export interface BoardClient {
  readonly readAuth: () => Op<string, GhFailure>;
  readonly openCache: () => Cache;
  readonly loadBoard: (
    repository: string,
    now: number,
    cache: Cache,
    token: string,
    trust: AuthorTrust,
  ) => Op<Board, GhFailure>;
  readonly details: (
    repository: string,
    cache: Cache,
    token: string,
    board: Board,
    trust: AuthorTrust,
  ) => Details;
}

export const GH_BOARD_CLIENT: BoardClient = Object.freeze({
  readAuth: readAuthToken,
  openCache: () => openCache(fileStore(cacheFolder()), false),
  loadBoard,
  details: trackerDetails,
});

const CREDENTIALS_TEXT: Readonly<RegExp> = Object.freeze(/HTTP 401|Bad credentials/iu);

export interface BoardInput {
  readonly repository: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly trustedLogins: readonly string[];
  readonly actsFor?: ActsFor;
  readonly token?: () => Op<string, TrackerError>;
}

function tokenRead(input: BoardInput, client: BoardClient): Op<string, PickError> {
  const { token } = input;
  if (token === undefined) return tokenOf(input.env, client.readAuth);
  return mapError(token(), (error) => new PickError({ message: error.message }));
}

export function pickBoardSource(
  input: BoardInput,
  client: BoardClient = GH_BOARD_CLIENT,
): BoardSource {
  const { trustedLogins, actsFor } = input;
  const trust: AuthorTrust = { trustedLogins, ...(actsFor === undefined ? {} : { actsFor }) };
  let token: string | undefined;
  let cache: Cache | undefined;
  return {
    board: (now) =>
      op<{ errors: GhFailure }>('pick-board')(async (ctx) => {
        const known = input.token === undefined ? token : undefined;
        const current = known ?? (await ctx.use(tokenRead(input, client)));
        token = current;
        cache ??= client.openCache();
        const open = cache;
        const loaded = await ctx.use(
          asResult(client.loadBoard(input.repository, now, open, current, trust)),
        );
        if (loaded.kind === 'defect' || loaded.kind === 'aborted') return panic(causeOf(loaded));
        if (loaded.kind === 'failure') {
          if (CREDENTIALS_TEXT.test(loaded.error.message)) token = undefined;
          return ctx.fail(loaded.error);
        }
        const board = loaded.value;
        return {
          board,
          details: client.details(input.repository, open, current, board, trust),
          loads: () => open.stats(),
        };
      }),
  };
}
