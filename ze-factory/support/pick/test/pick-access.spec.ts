import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { ghCallWithRetry, GhRateLimitError, PickError } from '../src/index.ts';
import type { Board, Cache, GhAccess, GhFailure, GhSend } from '../src/index.ts';
import { loadBoard, trackerDetails } from '../src/tracker.ts';

const CLOCK: Clock = { now: () => 1000, sleep: async () => Promise.resolve() };
const TRUST = { trustedLogins: [] };
const CACHE: Cache = {
  remember: (_key, _maxAge, load) => load(),
  stats: () => ({ hits: 0, calls: 0 }),
};
const BOARD: Board = {
  issues: [
    {
      number: 7,
      title: '',
      labels: [],
      createdAt: '',
      body: '',
      blockedBy: 1,
      blocking: 0,
      updatedAt: 't1',
    },
  ],
  pulls: [],
  claimRefs: new Set(),
  now: 0,
};

function senderOf(answer: () => string | GhFailure): {
  readonly send: GhSend;
  readonly seen: { readonly path: string; readonly pageRows: number | undefined }[];
} {
  const seen: { readonly path: string; readonly pageRows: number | undefined }[] = [];
  const send: GhSend =
    (args, options): Op<string, GhFailure> =>
    async () => {
      const path = args.find((arg) => /^(?:repos|graphql)/u.test(arg)) ?? '';
      seen.push({ path, pageRows: options.pageRows });
      const said = answer();
      return Promise.resolve(typeof said === 'string' ? ok(said) : err(said));
    };
  return { send, seen };
}

function heldAccess(rows: string | undefined, send: GhSend): GhAccess {
  return { send, held: () => async () => Promise.resolve(ok(rows)) };
}

describe('the board of pick over the calls of its host: unit tests generated from this BDD description: Given a host that sends the gh calls and holds item rows, When pick loads a board and its details, Then every call goes through the sender, the page size is named only for the lists that no filter cuts, the comments and the blockers come from the held rows with no call, missing held rows fall back to a call, and a rate limit that names its wait is not tried again', () => {
  it('[PKA-01] [regression] each call of a board load goes through the sender, and only an uncut list names its page size (valid)', async () => {
    const { send, seen } = senderOf(() => '');
    const loaded = loadBoard('o/r', 1000, CACHE, { send }, TRUST);
    const got = await run(loaded, {}, { clock: CLOCK });
    expect(got.kind).toBe('ok');
    const pages = Object.fromEntries(
      new Map(seen.map(({ path, pageRows }) => [path.split('?')[0] ?? '', pageRows])),
    );
    expect(pages).toStrictEqual({
      'repos/o/r/issues': undefined,
      'repos/o/r/pulls': 100,
      'repos/o/r/git/matching-refs/heads/claim': 100,
    });
  });

  it('[PKA-02] [regression] held rows give the comments and the blockers with no call, and keep who is trusted (valid)', async () => {
    const { send, seen } = senderOf(() => '');
    const said = { created_at: 'a', updated_at: 'b', body: 'hi', login: 'x', trusted: true };
    const comments = trackerDetails(
      'o/r',
      CACHE,
      heldAccess(JSON.stringify(said), send),
      BOARD,
      TRUST,
    );
    const read = await run(comments.comments(7, undefined), {}, { clock: CLOCK });
    expect(read).toStrictEqual(ok([{ createdAt: 'a', updatedAt: 'b', body: 'hi', trusted: true }]));
    const blocker = JSON.stringify({ number: 5, state: 'closed', labels: ['stage:done'] });
    const blockers = trackerDetails('o/r', CACHE, heldAccess(blocker, send), BOARD, TRUST);
    expect(await run(blockers.blockers(7), {}, { clock: CLOCK })).toStrictEqual(
      ok([{ number: 5, open: false, labels: ['stage:done'] }]),
    );
    expect(seen).toStrictEqual([]);
  });

  it('[PKA-03] [regression] an item with no held rows is read with a call (invalid)', async () => {
    const { send, seen } = senderOf(() => '');
    const details = trackerDetails('o/r', CACHE, heldAccess(undefined, send), BOARD, TRUST);
    await run(details.comments(7, undefined), {}, { clock: CLOCK });
    expect(seen.map(({ path }) => path)).toStrictEqual([
      'repos/o/r/issues/7/comments?per_page=100',
    ]);
  });

  it('[PKA-04] [regression] a rate limit with a known wait is not tried again, a short outage is (exceptional)', async () => {
    const limited = senderOf(
      () => new GhRateLimitError({ message: 'x', transient: true, retryAfter: 9 }),
    );
    const paused = ghCallWithRetry(['api', 'repos/o/r'], { send: limited.send });
    await run(paused, {}, { clock: CLOCK });
    expect(limited.seen).toHaveLength(1);
    const down = senderOf(() => new PickError({ message: 'x', transient: true }));
    const retried = ghCallWithRetry(['api', 'repos/o/r'], { send: down.send });
    await run(retried, {}, { clock: CLOCK });
    expect(down.seen.length).toBeGreaterThan(1);
  });
});
