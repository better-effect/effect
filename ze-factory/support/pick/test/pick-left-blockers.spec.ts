import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { BOARD_MAX_AGE, NO_TRUSTED_LOGINS, PickError } from '../src/index.ts';
import type { Blocker, Board, Cache, GhFailure, Issue } from '../src/index.ts';
import { trackerDetails } from '../src/tracker.ts';
import { valueOf } from './support/results.ts';

function issue(number: number): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels: ['stage:green'],
    createdAt: '2026-12-01',
    body: '',
    blockedBy: 1,
    blocking: 0,
    updatedAt: 'x',
  };
}

function row(number: number, state: string): string {
  return JSON.stringify({ number, state, labels: ['kind:feature'] });
}

interface Asked {
  readonly key: string;
  readonly maxAge: number | undefined;
}

function cacheOf(
  kept: string,
  live: string | undefined,
): { readonly cache: Cache; readonly asked: Asked[] } {
  const asked: Asked[] = [];
  const cache: Cache = {
    remember: (key, maxAge) =>
      op<{ errors: GhFailure }>('remember')(async (ctx) => {
        asked.push({ key, maxAge });
        await ctx.sleep(0);
        if (maxAge === undefined) return kept;
        return live ?? ctx.fail(new PickError({ message: 'no answer' }));
      }),
    stats: () => ({ hits: 0, calls: 0 }),
  };
  return { cache, asked };
}

const ON_BOARD: Board = {
  issues: [issue(1), issue(9)],
  pulls: [],
  claimRefs: new Set(),
  now: 0,
};

async function blockersFrom(cache: Cache, reread?: boolean): Promise<readonly Blocker[]> {
  const options = reread === undefined ? undefined : { rereadLeftBlockers: reread };
  const details = trackerDetails('o/r', cache, 'token', ON_BOARD, NO_TRUSTED_LOGINS, options);
  await runOp(details.blockers(1));
  return valueOf(await runOp(details.blockers(1)));
}

describe('pick blockers that left the board: unit tests generated from this BDD description: Given a board that holds every open issue and a kept blocker list that still calls a blocker open, When that blocker is not on the board and rereadLeftBlockers is on, Then the list is read again under the same key with the age limit of the board and the answer of GitHub counts, a list whose open blockers are all on the board is not read again, a failed read keeps the old list, and with the option off or absent nothing is read again', () => {
  it('[PKLB-01] a blocker that closed after its row was kept no longer blocks the line (valid)', async () => {
    const { cache, asked } = cacheOf(row(7, 'open'), row(7, 'closed'));
    expect(await blockersFrom(cache, true)).toStrictEqual([
      { number: 7, open: false, labels: ['kind:feature'] },
    ]);
    expect(asked).toStrictEqual([
      { key: 'o/r/blockers-1-x-1', maxAge: undefined },
      { key: 'o/r/blockers-1-x-1', maxAge: BOARD_MAX_AGE },
    ]);
  });

  it('[PKLB-02] a list with an open blocker on the board or with closed blockers only is not read again (valid)', async () => {
    for (const kept of [row(9, 'open'), row(7, 'closed')]) {
      const { cache, asked } = cacheOf(kept, row(7, 'open'));
      await blockersFrom(cache, true);
      expect(asked.map(({ maxAge }) => maxAge)).toStrictEqual([undefined]);
    }
  });

  it('[PKLB-03] the old behaviour stays with the option off or absent (invalid)', async () => {
    for (const reread of [false, undefined]) {
      const { cache, asked } = cacheOf(row(7, 'open'), row(7, 'closed'));
      expect((await blockersFrom(cache, reread)).map(({ open }) => open)).toStrictEqual([true]);
      expect(asked).toHaveLength(1);
    }
  });

  it('[PKLB-04] a failed second read keeps the blocker open (exceptional)', async () => {
    const { cache } = cacheOf(row(7, 'open'), undefined);
    expect((await blockersFrom(cache, true)).map(({ open }) => open)).toStrictEqual([true]);
  });
});
