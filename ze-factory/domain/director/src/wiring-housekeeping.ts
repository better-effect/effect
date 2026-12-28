import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  HOME_FILES,
  SECOND_MS,
  holdPolicyOf,
  homeOf,
  sameHold,
  startedHold,
} from '@better-effect/zf-model';
import type { BreakerConfig, GitError, StateError } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { RunFiles, StateCell } from '@better-effect/zf-state';
import {
  LEGACY_SCRATCH_FOLDER,
  SCRATCH_SUBFOLDER,
  isTidyCandidate,
  worktreesRootOf,
} from '@better-effect/zf-worktrees';
import type { AsidePrune } from '@better-effect/zf-worktrees';
import { cloneCareOf } from './clone-care.ts';
import type { CloneCareMemory } from './clone-care.ts';
import { dailyChecksStepOf } from './daily-checks.ts';
import { foreignOf, heldQuietOf } from './earlier-names.ts';
import { liveRunDirs, removeOldRunFolders } from './housekeeping-runs.ts';
import type { Log } from '@better-effect/zf-ports';
import { DAY_MS } from './housekeeping.ts';
import type { PruneCounts } from './housekeeping.ts';
import { dueNowFor } from './holds.ts';
import { housekeepingStepOf } from './housekeeping-steps.ts';
import type { HousekeepingPorts } from './housekeeping-steps.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { mergedPartOf } from './merged-pulls.ts';
import { fingerprintOf } from './cleanup-fingerprint.ts';
import { keepingPlace } from './cleanup-place.ts';
import { instanceOf, liveBranchesOf, liveWorktreePaths, startPruneOf } from './wiring-leftovers.ts';
import { aheadPaths } from './ahead-state.ts';
import { poolPaths } from './pool-state.ts';
import { recentPaths, tidyPass } from './worktree-tidy.ts';
import type { RecentRule } from './worktree-tidy.ts';
import { newCleanupMemory, worktreeCleanupOf } from './worktree-cleanup.ts';
import type { CleanupPorts, TidyInput } from './worktree-cleanup.ts';
import { wipSweepOf } from './wip-sweep.ts';
import type { WipSweepMemory } from './wip-sweep.ts';
import { wipPushOf } from './wiring-order-tuning.ts';
import { keptFor } from './kept.ts';
import type { DailyMemory } from './daily-checks.ts';
import type { HousekeepingMemory } from './housekeeping-steps.ts';

const cleanupMemoryFor = Object.freeze(keptFor(newCleanupMemory));
const dailyMemoryFor = Object.freeze(keptFor((): DailyMemory => ({ versions: undefined })));
const housekeepingMemoryFor = Object.freeze(
  keptFor((): HousekeepingMemory => ({ fullAt: undefined })),
);

const cloneCareMemoryFor = Object.freeze(keptFor((): CloneCareMemory => ({ dueAt: undefined })));

const wipSweepMemoryFor = Object.freeze(keptFor((): WipSweepMemory => ({ after: 0 })));

const MARK_FILE = 'run-id';

function recentRuleOf(c: WiringContext, now: number): RecentRule {
  const { mainClone, config } = c.plan;
  return {
    roots: [
      worktreesRootOf(mainClone, config.worktreesFolder),
      path.join(c.commonDir, config.scratchFolder),
    ],
    scratchMarks: [`/${SCRATCH_SUBFOLDER}/`, `/${LEGACY_SCRATCH_FOLDER}/`],
    scratchKeepDays: config.retention.scratchKeepDays,
    modifiedAt: (entry) => c.deps.files.runs.modifiedAt(entry, ''),
    now,
  };
}

function boundPartOf(c: WiringContext): Pick<CleanupPorts, 'bound'> {
  const passSeconds = c.plan.config.cleanup?.passSeconds ?? 0;
  if (passSeconds === 0) return {};
  return {
    bound: {
      passMs: passSeconds * SECOND_MS,
      now: () => c.deps.clock.now(),
      recent: (paths, now) => recentPaths(recentRuleOf(c, now), paths),
    },
  };
}

function tidyOf(
  c: WiringContext,
  files: RunFiles,
  input: TidyInput,
): Op<PruneCounts, StateError | GitError> {
  const { config } = c.plan;
  const base = startPruneOf(c, files);
  const aside: AsidePrune = {
    before: input.now - config.retention.scratchKeepDays * DAY_MS,
    sinkOf: base.sinkOf,
    write: (file, text) =>
      op('aside-patch-write')(async (task) => {
        const wrote = await task.use(settle(files.writeText(file, text)));
        return wrote.kind === 'ok';
      }),
  };
  const merged = mergedPartOf(config, () => c.tracker);
  return tidyPass(
    { ...base, ...merged, note: input.note, lockLight: true, aside, bound: input.bound },
    {
      entries: input.entries,
      skip: input.skip,
      recent: recentRuleOf(c, input.now),
    },
  );
}

export function cleanupPortsOf(c: WiringContext, files: RunFiles): CleanupPorts {
  const shape = {
    root: worktreesRootOf(c.plan.mainClone, c.plan.config.worktreesFolder),
    legacyRoot: path.join(c.commonDir, c.plan.config.scratchFolder),
  };
  const home = homeOf(c.deps.env, c.deps.host.userHome);
  const { earlier: rule, standing } = startPruneOf(c, files);
  const earlier = rule === undefined ? undefined : heldQuietOf(rule, () => c.deps.clock.now());
  return {
    ...boundPartOf(c),
    log: c.deps.log,
    entries: () => c.git.worktrees(),
    isCandidate: (entry) => isTidyCandidate(shape, entry),
    tidy: (input) => tidyOf(c, files, input),
    writeList: (text) => c.deps.files.runs.write(home, HOME_FILES.keptWorktrees, text),
    listFile: path.join(home, HOME_FILES.keptWorktrees),
    admins: () => c.git.adminDirs(),
    foreign: (admin) =>
      foreignOf(
        {
          owner: `${c.cell.get().login}/${c.cell.get().machine}/`,
          instance: instanceOf(c),
          standing,
          earlier,
          read: (folder) => c.deps.files.runs.read(folder, MARK_FILE),
        },
        admin,
      ),
    fingerprint: (entry, admin) =>
      fingerprintOf(
        { modifiedAt: (dir, name) => c.deps.files.runs.modifiedAt(dir, name) },
        entry,
        admin,
      ),
    live: () =>
      new Set([
        ...liveWorktreePaths(c.cell.get()),
        ...aheadPaths(c.memory.ahead),
        ...poolPaths(c.memory.pool),
      ]),
  };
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
    const now = c.now();
    await task.use(
      updateHolds(c.cell, (holds) => dueNowFor(holds, 'start-screen', harness, c.cell.get(), now)),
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
    dailyMemoryFor(c.memory),
  );
  return step;
}

function runFoldersOf(c: WiringContext, now: number): Op<number, StateError> {
  return op<{ errors: StateError }>('housekeeping-run-folders-all')(async (task) => {
    const { config } = c.plan;
    let removed = 0;
    for (const folder of [config.scratchFolder, ...config.earlierScratchFolders]) {
      removed += await task.use(
        removeOldRunFolders({
          runs: c.deps.files.runs,
          root: path.join(c.commonDir, folder),
          home: homeOf(c.deps.env, c.deps.host.userHome),
          live: liveRunDirs(c.cell.get()),
          now,
          days: config.retention.runFolderDays,
          failedDays: config.retention.failedRunFolderDays,
          log: c.deps.log,
        }),
      );
    }
    return removed;
  });
}

function wipSweepPart(c: WiringContext): Pick<HousekeepingPorts, 'wipSweep'> {
  if (!wipPushOf(c.plan.config)) return {};
  const live = (): readonly number[] =>
    c.cell.get().slots.flatMap(({ run }) => (run === null ? [] : [run.issue]));
  const ports = { git: c.git, tracker: c.tracker, log: c.deps.log, live };
  return { wipSweep: wipSweepOf(ports, wipSweepMemoryFor(c.memory)) };
}

function cleanupOf(c: WiringContext, files: RunFiles): HousekeepingPorts['cleanup'] {
  const home = homeOf(c.deps.env, c.deps.host.userHome);
  const { runs } = c.deps.files;
  const memory = cleanupMemoryFor(c.memory);
  return keepingPlace(
    {
      log: c.deps.log,
      read: () => runs.read(home, HOME_FILES.cleanupPlace),
      write: (text) => runs.write(home, HOME_FILES.cleanupPlace, text),
    },
    memory,
    worktreeCleanupOf(cleanupPortsOf(c, files), memory),
  );
}

export function housekeepingPortsOf(c: WiringContext, files: RunFiles): HousekeepingPorts {
  return {
    log: c.deps.log,
    now: () => c.deps.clock.now(),
    runFolders: (now) => runFoldersOf(c, now),
    cleanup: cleanupOf(c, files),
    branches: () => c.git.branchCount('*', c.plan.flags.baseRef),
    ...(c.plan.config.cloneCare === undefined
      ? {}
      : {
          cloneCare: cloneCareOf(
            {
              git: c.git,
              lock: c.lock,
              log: c.deps.log,
              now: () => c.deps.clock.now(),
              baseRef: c.plan.flags.baseRef,
              liveBranches: () => liveBranchesOf(c.cell.get()),
              config: c.plan.config.cloneCare,
            },
            cloneCareMemoryFor(c.memory),
          ),
        }),
    ...wipSweepPart(c),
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
  const step = housekeepingStepOf(housekeepingPortsOf(c, files), housekeepingMemoryFor(c.memory));
  return (input) => step(input);
}
