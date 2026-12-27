import path from 'node:path';
import { runFilesOf } from '@better-effect/zf-state';
import { op } from '@better-effect/kernel';
import { attempt, withWait } from '@better-effect/zf-model';
import type { EarlyDeps, GateDeps, TrialTree } from '@better-effect/zf-gates';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { refreshMainConflicts } from '@better-effect/zf-work-order';
import { dropEarlyTree, earlyTreePathOf, makeEarlyTree } from '@better-effect/zf-worktrees';
import { patchRun, timed } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import type { FinishDeps } from './finish-types.ts';
import { runExecOf } from './loop-jobs.ts';
import { waitUnion } from './wait-union.ts';

export interface Tally {
  waitedMs: number;
  readonly added: (from: number, to: number) => number;
}

export function newTally(): Tally {
  return { waitedMs: 0, added: waitUnion() };
}

export function ownDepsOf(d: FinishDeps, runner: string | undefined): Omit<EarlyDeps, 'exec'> {
  const { reuse, lanes, lintParts, remoteWaitsMs } = d.gating;
  return {
    git: d.git,
    readText: d.readText,
    exists: d.exists,
    clearLog: (file) => d.files.write(path.dirname(file), path.basename(file), ''),
    env: d.env,
    denied: d.denied,
    runner,
    ...(reuse === undefined ? {} : { reuse }),
    ...(lanes === undefined ? {} : { lanes }),
    ...(lintParts === undefined ? {} : { lintParts }),
    now: () => d.clock.now(),
    log: d.log,
    ...(remoteWaitsMs === undefined ? {} : { remoteWaitsMs }),
    times: d.times,
  };
}

const TRIAL_SLOT_END = '-trial';
const TRIAL_FOLDER = 'trial';

export function trialTreeOf(d: FinishDeps, held: Held): TrialTree | undefined {
  const { gitLock: lock, git, mainClone, worktreesFolder } = d;
  const { slot } = held.slot;
  const { issue, runDir, runId, worktree } = held.run;
  if (d.commands.redGreenTrial !== true || lock === undefined || worktree === null)
    return undefined;
  const place = { mainClone, worktreesFolder, slot: `${slot}${TRIAL_SLOT_END}` };
  const owner = {
    kind: 'prepare' as const,
    slot,
    issue,
    cancelled: () => d.stopped(slot),
    beside: true,
  };
  const deps = {
    git,
    lock,
    files: runFilesOf(d.files),
    exec: queuedExec(d.gating.queue, owner, d.exec),
  };
  return {
    make: (sha) =>
      op('trial-tree-make')(async (ctx) => {
        const instance = await ctx.use(attempt(git.readWorktreeInstance(worktree.path)));
        if (instance.kind === 'failed' || instance.value === undefined) return undefined;
        return ctx.use(
          makeEarlyTree(deps, {
            ...place,
            sha,
            from: worktree.path,
            runId,
            instance: instance.value,
            nxCacheFolder: d.commands.cacheFolder,
            runDir: `${runDir}/${TRIAL_FOLDER}`,
          }),
        );
      }),
    drop: (sha) =>
      op('trial-tree-drop')(async (ctx) => {
        await ctx.use(dropEarlyTree(deps, earlyTreePathOf(place, sha)));
      }),
  };
}

export function gateDepsOf(
  a: ActInput,
  held: Held,
  input: { readonly runner: string | undefined; readonly tally: Tally },
): GateDeps {
  const { d } = a;
  const slot = held.slot.slot;
  const { runner, tally } = input;
  const early = d.earlyGates?.passes();
  const trialTree = trialTreeOf(d, held);
  const beside = d.gating.lanes !== undefined || d.gating.lintParts?.beside === true;
  return {
    ...ownDepsOf(d, runner),
    exec: runExecOf(
      d.gating.queue,
      {
        kind: 'gate',
        slot,
        issue: held.run.issue,
        claimedAt: held.run.phaseAt,
        cancelled: () => d.stopped(slot),
        beside,
        noteWait: (waitMs, runMs) => {
          const to = d.clock.now() - runMs;
          const from = to - waitMs;
          tally.waitedMs += beside ? tally.added(from, to) : waitMs;
          return patchRun(d, slot, (run) => timed(run, withWait(run.timing, { from, to })));
        },
      },
      d.exec,
      { jobs: d.gating.jobs, run: held.run },
    ),
    mainSides: (files) =>
      refreshMainConflicts(
        {
          git: d.git,
          files: runFilesOf(d.files),
          mergeInRun: d.faults?.mergeMainInRun === true,
        },
        held.run.runDir,
        files,
      ),
    passes: d.gating.passes,
    ...(early === undefined ? {} : { early }),
    ...(trialTree === undefined ? {} : { trialTree }),
    ...(d.gating.executor === undefined
      ? {}
      : {
          remote: {
            executor: d.gating.executor,
            writeLog: (file: string, text: string) =>
              d.files.write(path.dirname(file), path.basename(file), text),
          },
        }),
  };
}
