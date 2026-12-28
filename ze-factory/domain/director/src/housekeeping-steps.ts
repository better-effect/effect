import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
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
  readonly cloneCare?: () => Op<void, GitError>;
  readonly wipSweep?: () => Op<void, GitError>;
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
    Key in keyof Omit<
      HousekeepingReport,
      'failed' | 'problems' | 'ms' | 'full' | 'diskLow' | 'steps'
    >
  ]: HousekeepingReport[Key];
};

const PROBLEM_LIMIT = 300;

interface Pass {
  readonly ports: HousekeepingPorts;
  readonly tally: Tally;
  readonly failed: string[];
  readonly problems: Record<string, string>;
  readonly steps: Record<string, number>;
  halted: boolean;
}

function isStop(result: Result<unknown, unknown>): boolean {
  return result.kind === 'aborted' || (result.kind === 'defect' && isString(result.defect));
}

function guarded<A, E>(
  pass: Pass,
  step: { readonly name: string; readonly key: string },
  target: Op<A, E>,
): Op<A | undefined> {
  return op(`housekeeping-${step.name}`)(async (task) => {
    if (pass.halted) return undefined;
    const began = pass.ports.now();
    const result = await task.use(settle(target));
    pass.steps[step.key] = (pass.steps[step.key] ?? 0) + (pass.ports.now() - began);
    if (result.kind === 'ok') return result.value;
    pass.failed.push(step.name);
    const problem = messageOf(result);
    const why = isStop(result) ? `stopped: ${problem}` : problem;
    pass.problems[step.name] = why.slice(0, PROBLEM_LIMIT);
    if (result.kind !== 'failure') pass.halted = true;
    pass.ports.log.event({
      event: 'housekeeping-step-failed',
      detail: { step: step.name, problem },
    });
    return undefined;
  });
}

function diskStep(pass: Pass): Op<boolean> {
  const { ports, tally } = pass;
  return op('housekeeping-disk')(async (task) => {
    const free = await task.use(guarded(pass, { name: 'disk', key: 'disk' }, ports.freeBytes()));
    tally.freeGb = free === undefined ? undefined : bytesToGb(free);
    if (free === undefined || free >= ports.minFreeGb * GB) return false;
    const evidence = `${String(tally.freeGb)} GB free, need ${String(ports.minFreeGb)}`;
    await task.use(
      guarded(pass, { name: 'disk-hold', key: 'diskHold' }, ports.holdDiskLow(evidence)),
    );
    return true;
  });
}

function cleanupStep(pass: Pass, input: { readonly now: number; readonly low: boolean }): Op<void> {
  const { ports, tally } = pass;
  return op('housekeeping-cleanup')(async (task) => {
    const limit = input.low ? CLEANUP_PASS_LIMIT * CLEANUP_LOW_DISK_FACTOR : CLEANUP_PASS_LIMIT;
    const done = await task.use(
      guarded(
        pass,
        { name: 'worktree-cleanup', key: 'cleanup' },
        ports.cleanup({ now: input.now, limit }),
      ),
    );
    if (done === undefined) return;
    tally.worktreesRemoved = done.removedWorktrees;
    tally.scratchRemoved = done.removedScratch;
  });
}

function fullSteps(pass: Pass, input: { readonly now: number; readonly low: boolean }): Op<void> {
  const { ports, tally } = pass;
  return op('housekeeping-full')(async (task) => {
    const folders = await task.use(
      guarded(pass, { name: 'run-folders', key: 'runFolders' }, ports.runFolders(input.now)),
    );
    tally.runFoldersRemoved = folders ?? 0;
    tally.branches = await task.use(
      guarded(pass, { name: 'branches', key: 'branches' }, ports.branches()),
    );
    if (ports.wipSweep !== undefined) {
      await task.use(guarded(pass, { name: 'wip-branches', key: 'wipBranches' }, ports.wipSweep()));
    }
    if (ports.cloneCare === undefined || input.low) return;
    await task.use(guarded(pass, { name: 'clone-care', key: 'cloneCare' }, ports.cloneCare()));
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
      const pass: Pass = {
        ports,
        tally: {
          runFoldersRemoved: 0,
          worktreesRemoved: 0,
          scratchRemoved: 0,
          branches: undefined,
          freeGb: undefined,
        },
        failed: [],
        problems: {},
        steps: {},
        halted: false,
      };
      const low = await task.use(diskStep(pass));
      if (due) memory.fullAt = input.now;
      const full = due || low;
      await task.use(cleanupStep(pass, { now: input.now, low }));
      if (full) await task.use(fullSteps(pass, { now: input.now, low }));
      if (dailyDue(memory.dailyAt, input.now)) {
        memory.dailyAt = input.now;
        await task.use(guarded(pass, { name: 'daily', key: 'daily' }, ports.daily()));
      }
      const report: HousekeepingReport = {
        full,
        diskLow: low,
        ...pass.tally,
        failed: pass.failed,
        ...(pass.failed.length === 0 ? {} : { problems: pass.problems }),
        ms: ports.now() - started,
        steps: pass.steps,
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
    ...(report.problems === undefined ? {} : { problems: { ...report.problems } }),
    ms: report.ms,
    steps: { ...report.steps },
  };
}
