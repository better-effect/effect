import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdPolicyOf, isoOf, sameHold, startedHold } from '@better-effect/zf-model';
import type { BreakerConfig, GitError, HoldRecord, StateError } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { RunFiles, StateCell } from '@better-effect/zf-state';
import { LEGACY_SCRATCH_FOLDER, SCRATCH_SUBFOLDER } from '@better-effect/zf-worktrees';
import { dailyChecksStepOf } from './daily-checks.ts';
import { liveRunDirs, removeOldRunFolders } from './housekeeping-runs.ts';
import { recentWorktrees } from './housekeeping.ts';
import type { Log } from '@better-effect/zf-ports';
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

export interface RunnerHoldInput {
  readonly cell: StateCell;
  readonly breakers: BreakerConfig;
  readonly now: () => number;
  readonly log: Log;
}

export function runnerHoldOf(
  input: RunnerHoldInput,
  cause: 'disk-low' | 'credentials',
  evidence: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('housekeeping-runner-hold')(async (task) => {
    const key = { scope: 'runner', cause } as const;
    if (holdsOf(input.cell.get()).some((record) => sameHold(record, key))) return;
    const policy = holdPolicyOf(input.breakers, key.scope, key.cause);
    const now = input.now();
    await task.use(
      updateHolds(input.cell, (holds) => startedHold(holds, { ...key, evidence, now, policy })),
    );
    input.log.event({
      event: 'hold-start',
      detail: { scope: key.scope, cause: key.cause, evidence },
    });
  });
}

export function diskHoldOf(input: RunnerHoldInput, evidence: string): Op<void, StateError> {
  return runnerHoldOf(input, 'disk-low', evidence);
}

export function parksDueNow(
  c: { readonly cell: StateCell; readonly now: () => number },
  harness: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('housekeeping-parks-due')(async (task) => {
    const slots = c.cell
      .get()
      .slots.filter((record) => record.vendor === harness)
      .map((record) => `slot:${record.slot}`);
    const at = isoOf(c.now());
    await task.use(
      updateHolds(c.cell, (holds) => {
        const due = (record: HoldRecord): boolean =>
          record.cause === 'start-screen' &&
          !record.probing &&
          slots.includes(record.scope) &&
          record.nextProbeAt !== at;
        return holds.some(due)
          ? holds.map((record) => (due(record) ? { ...record, nextProbeAt: at } : record))
          : holds;
      }),
    );
  });
}

function dailyOf(c: WiringContext): HousekeepingPorts['daily'] {
  const hold: RunnerHoldInput = {
    cell: c.cell,
    breakers: c.plan.config.breakers,
    now: () => c.deps.clock.now(),
    log: c.deps.log,
  };
  const step = dailyChecksStepOf(
    {
      log: c.deps.log,
      checks: c.deps.dailyChecks,
      login: () => c.cell.get().login,
      holdCredentials: (evidence) => runnerHoldOf(hold, 'credentials', evidence),
      harnessChanged: (harness) =>
        parksDueNow({ cell: c.cell, now: () => c.deps.clock.now() }, harness),
    },
    { versions: undefined },
  );
  return step;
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
    minFreeGb: c.plan.config.disk.minFreeGb,
    holdDiskLow: (evidence) =>
      diskHoldOf(
        {
          cell: c.cell,
          breakers: c.plan.config.breakers,
          now: () => c.deps.clock.now(),
          log: c.deps.log,
        },
        evidence,
      ),
    daily: dailyOf(c),
  };
}

export function housekeepingOf(c: WiringContext, files: RunFiles): Steps['housekeeping'] {
  const step = housekeepingStepOf(housekeepingPortsOf(c, files), { fullAt: undefined });
  return (input) => step(input);
}
