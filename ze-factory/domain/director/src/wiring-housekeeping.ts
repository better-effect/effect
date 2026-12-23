import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { LEGACY_SCRATCH_FOLDER, SCRATCH_SUBFOLDER } from '@better-effect/zf-worktrees';
import { liveRunDirs, removeOldRunFolders } from './housekeeping-runs.ts';
import { recentWorktrees } from './housekeeping.ts';
import type { PruneCounts, WorktreeAge } from './housekeeping.ts';
import { housekeepingStepOf } from './housekeeping-steps.ts';
import type { HousekeepingPorts } from './housekeeping-steps.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { pruneAtStart, startPruneOf } from './wiring-leftovers.ts';

function ageOf(c: WiringContext, entryPath: string): Op<WorktreeAge> {
  return op('housekeeping-age')(async (task) => {
    const read = await task.use(settle(c.deps.files.runs.modifiedAt(entryPath, '')));
    return { path: entryPath, changedAt: read.kind === 'ok' ? read.value : undefined };
  });
}

function pruneOf(
  c: WiringContext,
  files: RunFiles,
  now: number,
): Op<PruneCounts, StateError | GitError> {
  return op<{ errors: StateError | GitError }>('housekeeping-prune')(async (task) => {
    const { mainClone, config } = c.plan;
    const entries = await task.use(c.git.worktrees());
    const ages: WorktreeAge[] = [];
    for (const entry of entries) ages.push(await task.use(ageOf(c, entry.path)));
    const extraKeep = recentWorktrees(ages, {
      roots: [
        `${mainClone}/${config.worktreesFolder}`,
        path.join(c.commonDir, config.scratchFolder),
      ],
      scratchMarks: [`/${SCRATCH_SUBFOLDER}/`, `/${LEGACY_SCRATCH_FOLDER}/`],
      now,
      scratchKeepDays: config.retention.scratchKeepDays,
    });
    return task.use(pruneAtStart({ ...startPruneOf(c, files), extraKeep }));
  });
}

export function housekeepingPortsOf(c: WiringContext, files: RunFiles): HousekeepingPorts {
  return {
    log: c.deps.log,
    now: () => c.deps.clock.now(),
    runFolders: (now) =>
      removeOldRunFolders({
        runs: c.deps.files.runs,
        root: path.join(c.commonDir, c.plan.config.scratchFolder),
        live: liveRunDirs(c.cell.get()),
        now,
        days: c.plan.config.retention.runFolderDays,
        failedDays: c.plan.config.retention.failedRunFolderDays,
        log: c.deps.log,
      }),
    prune: (now) => pruneOf(c, files, now),
    branches: () => c.git.branchCount('*', c.plan.flags.baseRef),
    freeBytes: () => c.deps.files.freeBytes(c.plan.mainClone),
  };
}

export function housekeepingOf(c: WiringContext, files: RunFiles): Steps['housekeeping'] {
  const step = housekeepingStepOf(housekeepingPortsOf(c, files), { fullAt: undefined });
  return (input) => step(input);
}
