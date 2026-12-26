import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CloneCareConfig, GitError, SerialLock } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import { DAY_MS } from './housekeeping.ts';

const HOUR_MS = 3_600_000;
const PER_EVENT = 100;

export interface CloneCarePorts {
  readonly git: Pick<GitPort, 'maintain' | 'removeMergedBranches'>;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly now: () => number;
  readonly baseRef: string;
  readonly liveBranches: () => readonly string[];
  readonly config: CloneCareConfig;
  readonly dropProofs?: () => Op<readonly string[]>;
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
            keep: ports.liveBranches(),
          }),
        ),
      );
      for (let at = 0; at < removed.length; at += PER_EVENT) {
        const branches = removed
          .slice(at, at + PER_EVENT)
          .map(({ branch, sha }) => ({ branch, sha }));
        ports.log.event({ event: 'clone-branches-removed', detail: { branches } });
      }
      const proofs = ports.dropProofs === undefined ? [] : await ctx.use(ports.dropProofs());
      if (proofs.length > 0) {
        ports.log.event({ event: 'plan-proofs-removed', detail: { refs: proofs } });
      }
      await ctx.use(git.maintain());
      ports.log.event({
        event: 'clone-care',
        detail: { branchesRemoved: removed.length, ms: ports.now() - now },
      });
    });
}
