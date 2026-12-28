import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { StateStore } from '@better-effect/zf-ports';

export const LIVE_MAX_BACKOFF_MS = 60_000;

export function liveUntilOf(state: DirectorState | undefined): number | undefined {
  const ends = (state?.slots ?? []).flatMap(({ role, run }) => {
    if (role !== 'worker' || run === null) return [];
    if (run.claimCommentId === null || run.finish.released) return [];
    const end = Date.parse(run.leaseUntil);
    return Number.isNaN(end) ? [] : [end];
  });
  return ends.length === 0 ? undefined : Math.max(...ends);
}

export function claimsLive(input: {
  readonly state: Pick<StateStore, 'read'>;
  readonly now: () => number;
}): () => Op<boolean> {
  return () =>
    op('supervisor-claims-live')(async (ctx) => {
      const read = await ctx.use(tried(input.state.read()));
      const until = read.ok ? liveUntilOf(read.value) : undefined;
      return until !== undefined && until > input.now();
    });
}
