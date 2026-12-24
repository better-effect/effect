import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { blockedFor } from './choose.ts';
import { candidates } from './model.ts';
import type { Board, Candidate, Details } from './model.ts';

export function pickableIn(
  board: Board,
  details: Details,
  state: string,
): Op<readonly Candidate[]> {
  return op('pickable-in')(async (ctx) => {
    const listed = candidates(board, undefined).filter((candidate) => candidate.state === state);
    const found: Candidate[] = [];
    for (const candidate of listed) {
      if ((await ctx.use(blockedFor(candidate, details))) === undefined) found.push(candidate);
    }
    return found;
  });
}
