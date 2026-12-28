import { describe, expect, it } from '@rstest/core';
import { err, ok, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type {
  Board,
  Cache,
  Details,
  DetailsOptions,
  GhAccess,
  GhFailure,
} from '@better-effect/tools-pick';
import { boardAccess, pickBoardSource } from '../src/board-source.ts';
import type { BoardClient } from '../src/board-source.ts';
import { sampleIssue } from '@better-effect/zf-testkit';

const REPOSITORY = 'octo/repo';
const NOW = 1_800_000_000_000;
const BOARD: Board = { issues: [], pulls: [], claimRefs: new Set(), now: NOW };
const DETAILS: Details = {
  comments: () => async () => Promise.resolve(ok([])),
  checksDone: () => async () => Promise.resolve(ok(true)),
  blockers: () => async () => Promise.resolve(ok([])),
};
const STATS = { hits: 3, calls: 5 };
const CACHE: Cache = {
  remember: () => async () => Promise.resolve(ok('')),
  stats: () => STATS,
};

interface Seen {
  readonly loads: { readonly repository: string; readonly now: number; readonly token: GhAccess }[];
  readonly details: string[];
  readonly trusts: (readonly string[])[];
  readonly options: (DetailsOptions | undefined)[];
  authReads: number;
  opened: number;
}

function clientOf(patch: {
  readonly auth?: () => Op<string, GhFailure>;
  readonly load?: () => Op<Board, GhFailure>;
}): { readonly client: BoardClient; readonly seen: Seen } {
  const seen: Seen = { loads: [], details: [], trusts: [], options: [], authReads: 0, opened: 0 };
  const client: BoardClient = {
    readAuth:
      patch.auth ??
      (() => {
        seen.authReads += 1;
        return async () => Promise.resolve(ok('from-gh'));
      }),
    openCache: () => {
      seen.opened += 1;
      return CACHE;
    },
    loadBoard: (repository, now, _cache, token, trust) => {
      seen.loads.push({ repository, now, token });
      seen.trusts.push(trust.trustedLogins);
      return patch.load?.() ?? (async () => Promise.resolve(ok(BOARD)));
    },
    details: (repository, _cache, _token, _board, trust, options) => {
      seen.options.push(options);
      seen.details.push(repository);
      seen.trusts.push(trust.trustedLogins);
      return DETAILS;
    },
  };
  return { client, seen };
}

describe('board source: unit tests generated from this BDD description: Given a GitHub token and the gh client of pick, When the board is read for a repository, Then the source loads the board with the token and a cache, gives the details and the load counts, keeps the token and the cache for the next read, and fails with the failure of the client instead of a board; When the caller takes an older board, Then the reads of the board accept that age and a read with no age limit keeps it (BSR-20, BSR-21)', () => {
  it('[BSR-01] reads the board with the token of the environment and gives the details and the load counts (valid)', async () => {
    const { client, seen } = clientOf({});
    const source = pickBoardSource(
      { repository: REPOSITORY, env: { GH_TOKEN: 'abc' }, trustedLogins: [] },
      client,
    );
    const read = await run(source.board(NOW));
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.value.board).toBe(BOARD);
    expect(read.value.details).toBe(DETAILS);
    expect(read.value.loads?.()).toStrictEqual(STATS);
    expect(seen.loads).toStrictEqual([{ repository: REPOSITORY, now: NOW, token: 'abc' }]);
    expect(seen.authReads).toBe(0);
  });

  it('[BSR-02] reads the token and opens the cache once for two reads (valid)', async () => {
    const { client, seen } = clientOf({});
    const source = pickBoardSource({ repository: REPOSITORY, env: {}, trustedLogins: [] }, client);
    await run(source.board(NOW));
    await run(source.board(NOW + 1));
    expect(seen.authReads).toBe(1);
    expect(seen.opened).toBe(1);
    expect(seen.loads.map((load) => load.token)).toStrictEqual(['from-gh', 'from-gh']);
  });

  it('[BSR-03] fails with the no-token failure when no variable and no gh login holds a token (invalid)', async () => {
    const { client, seen } = clientOf({ auth: () => async () => Promise.resolve(ok('  ')) });
    const source = pickBoardSource({ repository: REPOSITORY, env: {}, trustedLogins: [] }, client);
    const read = await run(source.board(NOW));
    expect(read.kind).toBe('failure');
    if (read.kind !== 'failure') return;
    expect(read.error).toBeInstanceOf(PickError);
    expect(read.error.message).toBe(
      'no GitHub token. Fix: export GH_TOKEN=$(gh auth token), then run pick again.',
    );
    expect(seen.loads).toStrictEqual([]);
  });

  it('[BSR-04] gives the failure of the board load and tries the token again on the next read (exceptional)', async () => {
    const failure = new PickError({ message: 'gh api repos/octo/repo/issues: HTTP 502' });
    const { client, seen } = clientOf({ load: () => async () => Promise.resolve(err(failure)) });
    const source = pickBoardSource(
      { repository: REPOSITORY, env: { GITHUB_TOKEN: 'tok' }, trustedLogins: [] },
      client,
    );
    const first = await run(source.board(NOW));
    expect(first).toStrictEqual({ kind: 'failure', error: failure });
    const second = await run(source.board(NOW + 1));
    expect(second.kind).toBe('failure');
    expect(seen.loads).toHaveLength(2);
  });

  it('[BSR-12] a named login gives the token in place of the variables and of gh, and its failure is the failure of the board (valid, exceptional)', async () => {
    const { client, seen } = clientOf({});
    const base = { repository: REPOSITORY, env: { GH_TOKEN: 'abc' }, trustedLogins: [] };
    const own = pickBoardSource(
      { ...base, token: () => async () => Promise.resolve(ok('own')) },
      client,
    );
    await run(own.board(NOW));
    expect(seen.loads.map((load) => load.token)).toStrictEqual(['own']);
    const error = new TrackerError({
      message: 'no GitHub token: the variable X is empty',
      class: 'credentials-lost',
      status: undefined,
      write: false,
    });
    const lost = pickBoardSource(
      { ...base, token: () => async () => Promise.resolve(err(error)) },
      client,
    );
    const read = await run(lost.board(NOW));
    expect(read.kind === 'failure' ? read.error.message : read.kind).toBe(error.message);
    expect(seen.authReads).toBe(0);
  });

  it('[BSR-11] a board load that fails with HTTP 401 or Bad credentials drops the token, so the next read takes the token again (exceptional)', async () => {
    for (const text of ['gh api repos/octo/repo/issues: HTTP 401', 'Bad credentials']) {
      const failure = new PickError({ message: text });
      const { client, seen } = clientOf({ load: () => async () => Promise.resolve(err(failure)) });
      const source = pickBoardSource(
        { repository: REPOSITORY, env: {}, trustedLogins: [] },
        client,
      );
      const first = await run(source.board(NOW));
      expect(first).toStrictEqual({ kind: 'failure', error: failure });
      await run(source.board(NOW + 1));
      expect(seen.authReads).toBe(2);
    }
  });

  it('[BSR-12] a board load that fails for another reason keeps the token and reads no new token (invalid)', async () => {
    const failure = new PickError({ message: 'gh api repos/octo/repo/issues: HTTP 502' });
    const { client, seen } = clientOf({ load: () => async () => Promise.resolve(err(failure)) });
    const source = pickBoardSource({ repository: REPOSITORY, env: {}, trustedLogins: [] }, client);
    await run(source.board(NOW));
    await run(source.board(NOW + 1));
    expect(seen.authReads).toBe(1);
  });

  it('[BSR-10] pickBoardSource passes the trusted logins to the board and the details (valid)', async () => {
    const { client, seen } = clientOf({});
    const source = pickBoardSource(
      { repository: REPOSITORY, env: { GH_TOKEN: 'abc' }, trustedLogins: ['octo-bot', 'dev2'] },
      client,
    );
    await run(source.board(NOW));
    expect(seen.trusts).toStrictEqual([
      ['octo-bot', 'dev2'],
      ['octo-bot', 'dev2'],
    ]);
  });

  const agesFor = async (ask?: { readonly maxAgeMs?: number }): Promise<unknown[]> => {
    const ages: unknown[] = [];
    const { client } = clientOf({});
    const cache: Cache = {
      remember: (_key, maxAge) => {
        ages.push(maxAge);
        return async () => Promise.resolve(ok(''));
      },
      stats: () => STATS,
    };
    const source = pickBoardSource(
      { repository: REPOSITORY, env: {}, trustedLogins: [] },
      {
        ...client,
        openCache: () => cache,
        loadBoard: (_repository, _now, given) =>
          op<{ errors: GhFailure }>('aged-board')(async (ctx) => {
            await ctx.use(given.remember('a', 120_000, () => async () => Promise.resolve(ok(''))));
            await ctx.use(
              given.remember('b', undefined, () => async () => Promise.resolve(ok(''))),
            );
            return BOARD;
          }),
      },
    );
    await run(source.board(NOW, ask));
    return ages;
  };

  it('[BSR-24] an older board is taken up to the asked age, and never a shorter one than the normal (valid, invalid)', async () => {
    expect(await agesFor({ maxAgeMs: 900_000 })).toStrictEqual([900_000, undefined]);
    expect(await agesFor({ maxAgeMs: 5 })).toStrictEqual([120_000, undefined]);
  });

  it('[BSR-25] a read with no asked age keeps the normal age (exceptional)', async () => {
    expect(await agesFor()).toStrictEqual([120_000, undefined]);
    expect(await agesFor({})).toStrictEqual([120_000, undefined]);
  });

  it('[BSR-26] the read options of the input reach the details, and an input without them passes none (valid)', async () => {
    const { client, seen } = clientOf({});
    const base = { repository: REPOSITORY, env: { GH_TOKEN: 'abc' }, trustedLogins: [] };
    await run(
      pickBoardSource({ ...base, details: { rereadLeftBlockers: true } }, client).board(NOW),
    );
    await run(pickBoardSource(base, client).board(NOW));
    expect(seen.options).toStrictEqual([{ rereadLeftBlockers: true }, undefined]);
  });

  it('[BSR-27] a named login is asked for its token at each read, and the bot of the config reaches the trust (valid)', async () => {
    const { client, seen } = clientOf({});
    const tokens = ['one', 'two'];
    const actsFor = { 'runner-app[bot]': 'octo' };
    const trusts: unknown[] = [];
    const source = pickBoardSource(
      {
        repository: REPOSITORY,
        env: {},
        trustedLogins: [],
        actsFor,
        token: () => async () => Promise.resolve(ok(tokens.shift() ?? 'none')),
      },
      {
        ...client,
        loadBoard: (repository, now, cache, token, trust) => {
          trusts.push(trust.actsFor);
          return client.loadBoard(repository, now, cache, token, trust);
        },
      },
    );
    await run(source.board(NOW));
    await run(source.board(NOW + 1));
    expect(seen.loads.map((load) => load.token)).toStrictEqual(['one', 'two']);
    expect(trusts).toStrictEqual([actsFor, actsFor]);
  });
});

describe('the board over the tracker: unit tests generated from this BDD description: Given a tracker that sends gh reads and holds items, When the board source reads, Then it asks for no token of its own, its calls and item rows come from the tracker, a rate limit keeps the wait to the reset, an outage stays transient, a failed item read gives no rows, and a tracker that sends no reads leaves the own token in use', () => {
  const failed = (name: TrackerError['class'], retryAfterMs?: number): TrackerError =>
    new TrackerError({
      message: name,
      class: name,
      status: undefined,
      write: false,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  const accessWith = (error: TrackerError) => {
    const access = boardAccess({
      ghRead: () => async () => Promise.resolve(err(error)),
      heldItems: () => async () => Promise.resolve(err(error)),
    });
    return typeof access === 'object' ? access : {};
  };

  it('[BSR-20] the source hands the calls of the tracker to pick and reads no token (valid)', async () => {
    const { client, seen } = clientOf({});
    const tracker = { ghRead: () => async () => Promise.resolve(ok('rows')) };
    const source = pickBoardSource(
      { repository: REPOSITORY, env: {}, trustedLogins: [], tracker },
      client,
    );
    expect((await run(source.board(NOW))).kind).toBe('ok');
    expect(seen.authReads).toBe(0);
    expect(typeof seen.loads[0]?.token).toBe('object');
  });

  it('[BSR-21] the held item gives the rows of its comments and of its blockers (valid)', async () => {
    const at = '2026-12-18T09:00:00Z';
    const access = boardAccess({
      ghRead: () => async () => Promise.resolve(ok('')),
      heldItems: () => async () =>
        Promise.resolve(
          ok(
            new Map([
              [
                7,
                {
                  issue: sampleIssue({ number: 7 }),
                  comments: [
                    {
                      id: 1,
                      url: '',
                      author: 'x',
                      createdAt: at,
                      updatedAt: at,
                      body: 'b',
                      trusted: false,
                    },
                  ],
                  blockers: [{ number: 5, open: true, labels: ['stage:red'] }],
                },
              ],
            ]),
          ),
        ),
    });
    const held = typeof access === 'object' ? access.held : undefined;
    if (held === undefined) return panic('no held rows');
    const comments = await run(held(7, 'comments'));
    expect(comments).toStrictEqual(
      ok(JSON.stringify({ created_at: at, updated_at: at, body: 'b', login: 'x', trusted: false })),
    );
    expect(await run(held(7, 'blockers'))).toStrictEqual(
      ok(JSON.stringify({ number: 5, state: 'open', labels: ['stage:red'] })),
    );
    expect(await run(held(8, 'comments'))).toStrictEqual(ok(undefined));
  });

  it('[BSR-22] a rate limit keeps its wait, an outage stays transient, and a failed item read gives no rows (exceptional)', async () => {
    const limited = accessWith(failed('rate-limited', 90_000));
    const got = await run(
      limited.send?.([], { timeoutMs: 1 }) ?? (async () => Promise.resolve(ok(''))),
    );
    expect(got.kind === 'failure' ? got.error : got.kind).toMatchObject({
      name: 'GhRateLimitError',
      retryAfter: 90_000,
    });
    const down = accessWith(failed('outage'));
    const out = await run(
      down.send?.([], { timeoutMs: 1 }) ?? (async () => Promise.resolve(ok(''))),
    );
    expect(out.kind === 'failure' ? out.error : out.kind).toMatchObject({
      name: 'PickError',
      transient: true,
    });
    expect(
      await run(down.held?.(7, 'comments') ?? (async () => Promise.resolve(ok('x')))),
    ).toStrictEqual(ok(undefined));
  });

  it('[BSR-23] a tracker that sends no reads, or no tracker, leaves the own token in use (invalid)', async () => {
    expect(boardAccess(undefined)).toBeUndefined();
    expect(boardAccess({})).toBeUndefined();
    const { client, seen } = clientOf({});
    await run(
      pickBoardSource(
        { repository: REPOSITORY, env: {}, trustedLogins: [], tracker: {} },
        client,
      ).board(NOW),
    );
    expect(seen.authReads).toBe(1);
  });
});
