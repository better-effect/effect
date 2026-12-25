import { map, mapError, orElse } from '@better-effect/core';
import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  cacheFolder,
  fileStore,
  GhRateLimitError,
  loadBoard,
  openCache,
  PickError,
  readAuthToken,
  tokenOf,
  trackerDetails,
} from '@better-effect/tools-pick';
import type {
  AuthorTrust,
  Board,
  Cache,
  Details,
  DetailsOptions,
  GhAccess,
  GhFailure,
} from '@better-effect/tools-pick';
import type { ActsFor, TrackerError } from '@better-effect/zf-model';
import type { BoardSource, HeldItem, TrackerPacing } from '@better-effect/zf-ports';

export interface BoardClient {
  readonly readAuth: () => Op<string, GhFailure>;
  readonly openCache: () => Cache;
  readonly loadBoard: (
    repository: string,
    now: number,
    cache: Cache,
    access: GhAccess,
    trust: AuthorTrust,
  ) => Op<Board, GhFailure>;
  readonly details: (
    repository: string,
    cache: Cache,
    access: GhAccess,
    board: Board,
    trust: AuthorTrust,
    options?: DetailsOptions,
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
  readonly tracker?: Pick<TrackerPacing, 'ghRead' | 'heldItems'>;
  readonly details?: DetailsOptions;
}

function failureOf(error: TrackerError): GhFailure {
  const { message, retryAfterMs } = error;
  if (error.class === 'rate-limited') {
    return new GhRateLimitError({
      message,
      cause: error,
      transient: true,
      ...(retryAfterMs === undefined ? {} : { retryAfter: retryAfterMs }),
    });
  }
  return new PickError({
    message,
    cause: error,
    ...(error.class === 'outage' ? { transient: true as const } : {}),
  });
}

function rowsOfItem(
  item: HeldItem | undefined,
  part: 'comments' | 'blockers',
): readonly unknown[] | undefined {
  if (part === 'comments') {
    return item?.comments?.map(({ createdAt, updatedAt, body, author, trusted }) => ({
      created_at: createdAt,
      updated_at: updatedAt,
      body,
      login: author,
      trusted,
    }));
  }
  return item?.blockers?.map(({ number, open, labels }) => ({
    number,
    state: open ? 'open' : 'closed',
    labels,
  }));
}

export function boardAccess(tracker: BoardInput['tracker']): GhAccess | undefined {
  const { ghRead, heldItems } = tracker ?? {};
  if (ghRead === undefined) return undefined;
  const send = (...given: Parameters<typeof ghRead>): Op<string, GhFailure> =>
    mapError(ghRead(...given), failureOf);
  if (heldItems === undefined) return { send };
  return {
    send,
    held: (n, part) =>
      orElse(
        map(heldItems([n], part === 'blockers' ? { blockers: [n] } : {}), (items) =>
          rowsOfItem(items.get(n), part)
            ?.map((row) => JSON.stringify(row))
            .join('\n'),
        ),
        () => op('no-held-rows')(async () => Promise.resolve(undefined)),
      ),
  };
}

function tokenRead(input: BoardInput, client: BoardClient): Op<string, PickError> {
  const { token } = input;
  if (token === undefined) return tokenOf(input.env, client.readAuth);
  return mapError(token(), (error) => new PickError({ message: error.message }));
}

function agedCache(cache: Cache, maxAgeMs: number | undefined): Cache {
  if (maxAgeMs === undefined) return cache;
  return {
    ...cache,
    remember: (key, maxAge, load, fresh) =>
      cache.remember(
        key,
        maxAge === undefined ? undefined : Math.max(maxAge, maxAgeMs),
        load,
        fresh,
      ),
  };
}

export function pickBoardSource(
  input: BoardInput,
  client: BoardClient = GH_BOARD_CLIENT,
): BoardSource {
  const { trustedLogins, actsFor } = input;
  const trust: AuthorTrust = { trustedLogins, ...(actsFor === undefined ? {} : { actsFor }) };
  const shared = boardAccess(input.tracker);
  let token: string | undefined;
  let cache: Cache | undefined;
  const ownToken = op<{ errors: PickError }>('board-token')(async (ctx) => {
    if (token === undefined || input.token !== undefined) {
      token = await ctx.use(tokenRead(input, client));
    }
    return token;
  });
  return {
    board: (now, ask) =>
      op<{ errors: GhFailure }>('pick-board')(async (ctx) => {
        const current = shared ?? (await ctx.use(ownToken));
        cache ??= client.openCache();
        const open = cache;
        const loaded = await ctx.use(
          asResult(
            client.loadBoard(input.repository, now, agedCache(open, ask?.maxAgeMs), current, trust),
          ),
        );
        if (loaded.kind === 'defect' || loaded.kind === 'aborted') return panic(causeOf(loaded));
        if (loaded.kind === 'failure') {
          if (CREDENTIALS_TEXT.test(loaded.error.message)) token = undefined;
          return ctx.fail(loaded.error);
        }
        const board = loaded.value;
        return {
          board,
          details: client.details(input.repository, open, current, board, trust, input.details),
          loads: () => open.stats(),
        };
      }),
  };
}
