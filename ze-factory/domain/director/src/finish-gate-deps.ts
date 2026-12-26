import path from 'node:path';
import { runFilesOf } from '@better-effect/zf-state';
import { withWait } from '@better-effect/zf-model';
import type { EarlyDeps, GateDeps } from '@better-effect/zf-gates';
import { refreshMainConflicts } from '@better-effect/zf-work-order';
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

export function gateDepsOf(
  a: ActInput,
  held: Held,
  input: { readonly runner: string | undefined; readonly tally: Tally },
): GateDeps {
  const { d } = a;
  const slot = held.slot.slot;
  const { runner, tally } = input;
  const early = d.earlyGates?.passes();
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
