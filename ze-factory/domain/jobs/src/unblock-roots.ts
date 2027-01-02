import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { blockerRootsOf, flowChainOf } from '@better-effect/zf-claims';
import type { ChainRoot } from '@better-effect/zf-claims';
import type { Blocker, Board, Details } from '@better-effect/zf-model';

const BLOCKER_READS = 4;

export function readBlockerRoots(
  board: Board,
  details: Pick<Details, 'blockers'>,
): Op<readonly ChainRoot[]> {
  return op('unblock-read-roots')(async (ctx) => {
    const known = new Map<number, readonly Blocker[]>();
    for (;;) {
      const { roots } = flowChainOf({
        board,
        blockers: (issue) => known.get(issue),
        cooling: () => false,
        throughUnstaged: true,
      });
      const unread = roots.filter(({ code }) => code === 'blockers-unread');
      if (unread.length === 0) return blockerRootsOf(board, roots);
      const read = await ctx.use(
        all(
          unread.map(({ issue }) => details.blockers(issue)),
          { concurrency: BLOCKER_READS },
        ),
      );
      for (const [at, { issue }] of unread.entries()) known.set(issue, read[at] ?? []);
    }
  });
}
