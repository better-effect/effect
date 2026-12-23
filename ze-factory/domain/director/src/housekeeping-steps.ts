import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { GitError, JSONValue, StateError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { dailyDue } from './daily-checks.ts';
import { GB, bytesToGb, fullDue } from './housekeeping.ts';
import type { BranchCounts, HousekeepingReport } from './housekeeping.ts';
import { CLEANUP_LOW_DISK_FACTOR, CLEANUP_PASS_LIMIT } from './worktree-cleanup.ts';
import type { CleanupReport } from './worktree-cleanup.ts';

export interface HousekeepingPorts {
  readonly log: Log;
  readonly now: () => number;
  readonly runFolders: (now: number) => Op<number, StateError>;
  readonly cleanup: (input: {
    readonly now: number;
    readonly limit: number;
  }) => Op<CleanupReport, StateError | GitError>;
  readonly branches: () => Op<BranchCounts, GitError>;
  readonly freeBytes: () => Op<number | undefined>;
  readonly minFreeGb: number;
  readonly holdDiskLow: (evidence: string) => Op<void, StateError>;
  readonly daily: () => Op<void>;
}
export interface HousekeepingMemory {
  fullAt: number | undefined;
  dailyAt?: number | undefined;
}

type Tally = {
  -readonly [
    Key in keyof Omit<HousekeepingReport, 'failed' | 'ms' | 'full' | 'diskLow'>
  ]: HousekeepingReport[Key];
};

function guarded<A, E>(
  ports: HousekeepingPorts,
  failed: string[],
  name: string,
  target: Op<A, E>,
): Op<A | undefined> {
  return op(`housekeeping-${name}`)(async (task) => {
    const result = await task.use(settle(target));
    if (result.kind === 'ok') return result.value;
    failed.push(name);
    ports.log.event({
      event: 'housekeeping-step-failed',
      detail: { step: name, problem: messageOf(result) },
    });
    return undefined;
  });
}

function diskStep(ports: HousekeepingPorts, tally: Tally, failed: string[]): Op<boolean> {
  return op('housekeeping-disk')(async (task) => {
    const free = await task.use(guarded(ports, failed, 'disk', ports.freeBytes()));
    tally.freeGb = free === undefined ? undefined : bytesToGb(free);
    if (free === undefined || free >= ports.minFreeGb * GB) return false;
    const evidence = `${String(tally.freeGb)} GB free, need ${String(ports.minFreeGb)}`;
    await task.use(guarded(ports, failed, 'disk-hold', ports.holdDiskLow(evidence)));
    return true;
  });
}

function cleanupStep(
  ports: HousekeepingPorts,
  tally: Tally,
  failed: string[],
  input: { readonly now: number; readonly low: boolean },
): Op<void> {
  return op('housekeeping-cleanup')(async (task) => {
    const limit = input.low ? CLEANUP_PASS_LIMIT * CLEANUP_LOW_DISK_FACTOR : CLEANUP_PASS_LIMIT;
    const done = await task.use(
      guarded(ports, failed, 'worktree-cleanup', ports.cleanup({ now: input.now, limit })),
    );
    if (done === undefined) return;
    tally.worktreesRemoved = done.removedWorktrees;
    tally.scratchRemoved = done.removedScratch;
  });
}

function fullSteps(
  ports: HousekeepingPorts,
  tally: Tally,
  failed: string[],
  now: number,
): Op<void> {
  return op('housekeeping-full')(async (task) => {
    const folders = await task.use(guarded(ports, failed, 'run-folders', ports.runFolders(now)));
    tally.runFoldersRemoved = folders ?? 0;
    tally.branches = await task.use(guarded(ports, failed, 'branches', ports.branches()));
  });
}

export function housekeepingStepOf(
  ports: HousekeepingPorts,
  memory: HousekeepingMemory,
): (input: { readonly now: number }) => Op<HousekeepingReport> {
  return (input) =>
    op('housekeeping')(async (task) => {
      const started = ports.now();
      const due = fullDue(memory.fullAt, input.now);
      const failed: string[] = [];
      const tally: Tally = {
        runFoldersRemoved: 0,
        worktreesRemoved: 0,
        scratchRemoved: 0,
        branches: undefined,
        freeGb: undefined,
      };
      const low = await task.use(diskStep(ports, tally, failed));
      if (due) memory.fullAt = input.now;
      const full = due || low;
      await task.use(cleanupStep(ports, tally, failed, { now: input.now, low }));
      if (full) await task.use(fullSteps(ports, tally, failed, input.now));
      if (dailyDue(memory.dailyAt, input.now)) {
        memory.dailyAt = input.now;
        await task.use(guarded(ports, failed, 'daily', ports.daily()));
      }
      const report: HousekeepingReport = {
        full,
        diskLow: low,
        ...tally,
        failed,
        ms: ports.now() - started,
      };
      ports.log.event({ event: 'housekeeping', detail: eventOf(report) });
      return report;
    });
}

function eventOf(report: HousekeepingReport): Readonly<Record<string, JSONValue>> {
  return {
    full: report.full,
    diskLow: report.diskLow,
    runFoldersRemoved: report.runFoldersRemoved,
    worktreesRemoved: report.worktreesRemoved,
    scratchRemoved: report.scratchRemoved,
    branches: report.branches === undefined ? null : { ...report.branches },
    freeGb: report.freeGb ?? null,
    failed: report.failed,
    ms: report.ms,
  };
}
