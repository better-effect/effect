import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CloneCareConfig, GitError, SerialLock } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import { DAY_MS } from './housekeeping.ts';

const HOUR_MS = 3_600_000;
const NAMED = 20;

export interface CloneCarePorts {
  readonly git: Pick<GitPort, 'maintain' | 'removeMergedBranches'>;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly now: () => number;
  readonly baseRef: string;
  readonly config: CloneCareConfig;
}
export interface CloneCareMemory {
  dueAt: number | undefined;
}

export function cloneCareOf(
  ports: CloneCarePorts,
  memory: CloneCareMemory,
): () => Op<void, GitError> {
  const { config, git } = ports;
  return () =>
    op<{ errors: GitError }>('clone-care')(async (ctx) => {
      if (config.everyHours === 0) return;
      const now = ports.now();
      memory.dueAt ??= now + HOUR_MS;
      if (now < memory.dueAt) return;
      memory.dueAt = now + config.everyHours * HOUR_MS;
      const removed = await ctx.use(
        ports.lock.run(
          git.removeMergedBranches({
            patterns: config.mergedBranches,
            mergedInto: ports.baseRef,
            before: now - config.mergedBranchDays * DAY_MS,
          }),
        ),
      );
      await ctx.use(git.maintain());
      ports.log.event({
        event: 'clone-care',
        detail: {
          branchesRemoved: removed.length,
          branches: removed.slice(0, NAMED),
          ms: ports.now() - now,
        },
      });
    });
}
