import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GhRateLimitError } from '@better-effect/tools-pick';
import { BOARD_LIMIT_MS } from '@better-effect/zf-claims';
import type { BoardRead, CandidatePorts } from '@better-effect/zf-claims';

export type BoardAsked =
  | { readonly kind: 'board'; readonly read: BoardRead }
  | { readonly kind: 'failed'; readonly limited: boolean; readonly reason: string };

export function askBoard(candidates: CandidatePorts, now: number): Op<BoardAsked> {
  return op('background-board-read')(async (ctx) => {
    const read = await ctx.use(settle(timeout(candidates.source.board(now), BOARD_LIMIT_MS)));
    if (read.kind === 'ok') return { kind: 'board', read: read.value };
    const limited = read.kind === 'failure' && read.error instanceof GhRateLimitError;
    return { kind: 'failed', limited, reason: limited ? 'rate-limited' : read.kind };
  });
}
