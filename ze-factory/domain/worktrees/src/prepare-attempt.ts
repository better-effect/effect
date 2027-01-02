import type { PrepareInput, PrepareStep, PrepareTimes } from './prepare.ts';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Ran, Exec, GitPort } from '@better-effect/zf-ports';
import { attempt as attemptOp } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import {
  LOCKFILE,
  LOCKFILE_ONLY_ARGS,
  LOCKFILE_STEP_MS,
  lockfileMismatch,
} from './lockfile-repair.ts';
import { checkLock } from './lock-check.ts';
import { METADATA_FILL_ARGS, fillMetadata, metadataMissing } from './metadata-fill.ts';
import {
  graphFailed,
  passedRan,
  pauseOf,
  projectAbsent,
  retryable,
  timedOut,
  waitOf,
} from './prepare-ran.ts';
import { SYNC_ARGS, SYNC_STEP_MS, syncMismatch } from './sync-repair.ts';
import type { PrepareGit } from './install-match.ts';
import { branchFaultOf } from './prepare-branch-fault.ts';

export const INSTALL_KEY = 'install';
const REPAIR_KEY = 'lockfile-only';
const FILL_KEY = 'metadata-fill';
const SYNC_KEY = 'nx-sync';

const NX_PROGRAM = 'nx';

const GRAPH_NOTE = ' (nx graph)';
const REPAIR_NOTE = ' (lockfile repair)';
const SYNC_NOTE = ' (sync repair)';

function logText(step: PrepareStep, attempt: number, note: string, ran: Ran): string {
  const head = `=== ${step.key} attempt ${String(attempt)}${note}`;
  return ran.kind === 'error'
    ? `${head} not run: ${ran.text}\n`
    : `${head} exit ${String(ran.output.code)}\n${ran.output.stdout}${ran.output.stderr}\n`;
}

export function tryAppend(files: RunFiles, path: string, text: string): Op<void> {
  return recover(files.appendText(path, text), { StateError: (): undefined => undefined });
}

interface StepRun {
  readonly exec: Exec;
  readonly tryExec: (exec: Exec, input: PrepareInput, step: PrepareStep) => Op<Ran>;
  readonly files: RunFiles;
  readonly input: PrepareInput;
  readonly step: PrepareStep;
  readonly log: string;
  readonly attempts: number;
  readonly waitsMs: readonly number[];
  readonly syncOpen: boolean;
  readonly faults: string[];
}

function attemptOf(work: StepRun, attempt: number, note: string): Op<Ran | undefined> {
  const aborted = (): boolean => work.input.signal.aborted;
  return op('prepare-attempt')(async (ctx) => {
    if (aborted()) return undefined;
    const ran = await ctx.use(work.tryExec(work.exec, work.input, work.step));
    await ctx.use(tryAppend(work.files, work.log, logText(work.step, attempt, note, ran)));
    return aborted() ? undefined : ran;
  });
}

type Ended = 'passed' | 'failed' | 'stopped' | 'timed-out' | 'repaired' | 'sync-repaired';
export type StepEnd = Ended | 'branch-fault';

function repairStep(times: PrepareTimes | undefined): PrepareStep {
  return {
    key: REPAIR_KEY,
    args: LOCKFILE_ONLY_ARGS,
    limitMs: times?.stepMs[REPAIR_KEY] ?? LOCKFILE_STEP_MS,
  };
}

function fillStep(times: PrepareTimes | undefined): PrepareStep {
  return {
    key: FILL_KEY,
    args: METADATA_FILL_ARGS,
    limitMs: times?.stepMs[FILL_KEY] ?? LOCKFILE_STEP_MS,
  };
}

function filledMetadata(work: StepRun): Op<boolean> {
  const { input, files } = work;
  return op('prepare-metadata-fill')(async (ctx) => {
    const showFile = input.git?.showFile;
    const { privateDir } = input;
    if (showFile === undefined || privateDir === undefined) return false;
    const step = fillStep(input.times);
    const run = (folder: string): Op<Ran | undefined> =>
      attemptOf({ ...work, step, input: { ...input, worktree: folder } }, 1, '');
    return ctx.use(fillMetadata({ git: { showFile }, files, privateDir, run }));
  });
}

function repairRan(work: StepRun): Op<Ran | undefined> {
  const repair = { ...work, step: repairStep(work.input.times) };
  return op('prepare-repair-run')(async (ctx) => {
    const first = await ctx.use(attemptOf(repair, 1, REPAIR_NOTE));
    if (first === undefined || !metadataMissing(first)) return first;
    const filled = await ctx.use(filledMetadata(work));
    if (work.input.signal.aborted) return undefined;
    return filled ? ctx.use(attemptOf(repair, 2, REPAIR_NOTE)) : first;
  });
}

type LockGit = Pick<GitPort, 'head' | 'showFile'>;

function lockGitOf(git: PrepareGit | undefined): LockGit | undefined {
  const head = git?.head;
  const showFile = git?.showFile;
  return head === undefined || showFile === undefined ? undefined : { head, showFile };
}

function lockFaultOf(work: StepRun): Op<string | undefined> {
  const { input, files } = work;
  return op('prepare-lock-check')(async (ctx) => {
    const git = lockGitOf(input.git);
    if (git === undefined) return undefined;
    const head = await ctx.use(attemptOp(git.head(input.worktree)));
    if (head.kind !== 'ok') return 'the head of the branch cannot be read';
    const place = { git, files, worktree: input.worktree, head: head.value };
    const check = await ctx.use(checkLock(place));
    if (check.kind === 'listed') return undefined;
    return check.kind === 'unread' ? 'a lockfile cannot be read' : check.text;
  });
}

function repairedLock(work: StepRun): Op<'passed' | 'failed' | 'stopped'> {
  return op('prepare-repaired-lock')(async (ctx) => {
    const fixed = await ctx.use(repairRan(work));
    if (fixed === undefined) return 'stopped';
    if (!passedRan(fixed)) return 'failed';
    const fault = await ctx.use(lockFaultOf(work));
    if (fault === undefined) return 'passed';
    const refused = `=== ${REPAIR_KEY} refused: ${fault}\n`;
    await ctx.use(tryAppend(work.files, work.log, refused));
    return 'failed';
  });
}

interface HeldLock {
  readonly text: string | undefined;
}

function lockPath(input: PrepareInput): string {
  return `${input.worktree}/${LOCKFILE}`;
}

function heldLock(work: StepRun): Op<HeldLock | undefined> {
  return op('prepare-held-lock')(async (ctx) => {
    const read = await ctx.use(attemptOp(work.files.readText(lockPath(work.input))));
    return read.kind === 'ok' ? { text: read.value } : undefined;
  });
}

function lockPutBack(work: StepRun, held: HeldLock): Op<void> {
  const { files, input, log } = work;
  return op('prepare-lock-put-back')(async (ctx) => {
    const path = lockPath(input);
    const write = held.text === undefined ? files.remove(path) : files.writeText(path, held.text);
    const put = await ctx.use(attemptOp(write));
    if (put.kind === 'ok') return;
    const stays = `=== ${REPAIR_KEY}: the repaired ${LOCKFILE} stays in the tree\n`;
    await ctx.use(tryAppend(files, log, stays));
  });
}

function repairedInstall(work: StepRun): Op<StepEnd> {
  return op('prepare-lockfile-repair')(async (ctx) => {
    const held = await ctx.use(heldLock(work));
    if (held === undefined) return 'failed';
    const end = await ctx.use(repairedLock(work));
    if (end !== 'passed') {
      await ctx.use(lockPutBack(work, held));
      return end;
    }
    const again = await ctx.use(attemptOf(work, 2, REPAIR_NOTE));
    if (again === undefined) return 'stopped';
    if (passedRan(again)) return 'repaired';
    return timedOut(again) ? 'timed-out' : 'failed';
  });
}

function syncRepairStep(times: PrepareTimes | undefined): PrepareStep {
  return { key: SYNC_KEY, args: SYNC_ARGS, limitMs: times?.stepMs[SYNC_KEY] ?? SYNC_STEP_MS };
}

function syncedStep(work: StepRun, attempt: number): Op<StepEnd> {
  return op('prepare-sync-repair')(async (ctx) => {
    const synced = await ctx.use(
      attemptOf({ ...work, step: syncRepairStep(work.input.times) }, 1, SYNC_NOTE),
    );
    if (synced === undefined) return 'stopped';
    if (!passedRan(synced)) return 'failed';
    const again = await ctx.use(attemptOf(work, attempt + 1, SYNC_NOTE));
    if (again === undefined) return 'stopped';
    if (passedRan(again)) return 'sync-repaired';
    return timedOut(again) ? 'timed-out' : 'failed';
  });
}

function repairFor(work: StepRun, last: Ran, attempt: number): Op<StepEnd> | undefined {
  if (work.step.key === INSTALL_KEY && lockfileMismatch(last)) return repairedInstall(work);
  if (work.syncOpen && work.step.args[0] === NX_PROGRAM && syncMismatch(last)) {
    return syncedStep(work, attempt);
  }
  return undefined;
}

function graphAttempt(work: StepRun): Op<StepEnd> {
  return op('prepare-graph-attempt')(async (ctx) => {
    const extra = await ctx.use(attemptOf(work, work.attempts + 1, GRAPH_NOTE));
    if (extra === undefined) return 'stopped';
    if (passedRan(extra)) return 'passed';
    if (timedOut(extra)) return 'timed-out';
    if (!projectAbsent(work.step.project, extra)) return 'failed';
    const skipped = `=== ${work.step.key} skipped: the branch has no project ${work.step.project ?? ''}\n`;
    await ctx.use(tryAppend(work.files, work.log, skipped));
    return 'passed';
  });
}

function failedAttempt(work: StepRun, last: Ran, attempt: number): Op<StepEnd | undefined> {
  return op('prepare-failed-attempt')(async (ctx) => {
    if (timedOut(last)) return 'timed-out';
    const fault = branchFaultOf(work.input.changed, last, work.step.args, work.log);
    if (fault !== undefined) {
      work.faults.push(fault);
      return 'branch-fault';
    }
    const repair = repairFor(work, last, attempt);
    if (repair !== undefined) return ctx.use(repair);
    if (attempt >= work.attempts) return undefined;
    if (!retryable(last)) return 'failed';
    await ctx.use(pauseOf(work.input.signal, waitOf(work.waitsMs, attempt)));
    return undefined;
  });
}

export function stepOutcome(work: StepRun): Op<StepEnd> {
  return op('prepare-step')(async (ctx) => {
    let last: Ran | undefined;
    for (let attempt = 1; attempt <= work.attempts; attempt += 1) {
      last = await ctx.use(attemptOf(work, attempt, ''));
      if (last === undefined) return 'stopped';
      if (passedRan(last)) return 'passed';
      const end = await ctx.use(failedAttempt(work, last, attempt));
      if (end !== undefined) return end;
    }
    if (last === undefined || !graphFailed(last)) return 'failed';
    return ctx.use(graphAttempt(work));
  });
}
