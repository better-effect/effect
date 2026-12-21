import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorState, SerialLock } from '@better-effect/zf-model';
import type { Exec, GitPort, Log } from '@better-effect/zf-ports';
import { pruneLeftovers } from '@better-effect/zf-worktrees';

export interface StartPruneInput {
  readonly git: GitPort;
  readonly exec: Exec;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly state: DirectorState;
  readonly root: string;
}

export function pruneAtStart(input: StartPruneInput): Op<void> {
  return op('prune-leftovers-at-start')(async (ctx) => {
    const { state } = input;
    const keep = new Set(
      state.slots.flatMap((slot) => (slot.run?.worktree ? [slot.run.worktree.path] : [])),
    );
    const pruned = await ctx.use(
      pruneLeftovers(
        input.git,
        { owner: `${state.login}/${state.machine}/`, exec: input.exec, lock: input.lock },
        { root: input.root, keep },
      ),
    );
    for (const each of pruned) {
      input.log.event({
        event: 'leftover-worktree-removed',
        detail: { path: each.path, name: each.name, why: each.why },
      });
    }
  });
}
