import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran, Exec, GitPort } from '@better-effect/zf-ports';
import {
  GH_EMPTY_FOLDER,
  MINUTE_MS,
  attempt as attemptOp,
  attemptGit,
  guardVariables,
} from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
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
  PREPARE_WAITS_MS,
  graphFailed,
  passedRan,
  pauseOf,
  projectAbsent,
  retryable,
  timedOut,
  waitOf,
} from './prepare-ran.ts';
import { SYNC_ARGS, SYNC_STEP_MS, syncMismatch, tsconfigPath } from './sync-repair.ts';
import { clearInstall, installMatches, stampInstall } from './install-match.ts';
import type { PrepareGit } from './install-match.ts';
import { branchFaultOf } from './prepare-branch-fault.ts';
import { dropEmptyStubs } from './hook-stubs.ts';
import { doneStepsOf } from './prepare-done.ts';
import type { DoneSteps } from './prepare-done.ts';

export interface PrepareStep {
  readonly key: string;
  readonly args: readonly string[];
  readonly project?: string;
  readonly limitMs: number;
}
export type PrepareOutcome =
  | { readonly kind: 'ready'; readonly logs: readonly string[]; readonly branchFault?: string }
  | { readonly kind: 'failed'; readonly cause: `prepare-failed: ${string}`; readonly log: string }
  | { readonly kind: 'stopped' };
export interface StopSignal {
  readonly aborted: boolean;
}
export interface PrepareInput {
  readonly worktree: string;
  readonly mainClone: string;
  readonly nxCacheFolder: string;
  readonly runDir: string;
  readonly privateDir?: string | undefined;
  readonly head?: string | undefined;
  readonly signal: StopSignal;
  readonly git?: PrepareGit;
  readonly times?: PrepareTimes | undefined;
  readonly changed?: readonly string[] | undefined;
  readonly skip?: readonly string[] | undefined;
  readonly steps?: readonly string[] | undefined;
}
export interface PrepareTimes {
  readonly stepMs: Readonly<Record<string, number>>;
  readonly attempts: number;
  readonly waitsMs?: readonly number[];
  readonly dropEmptyHooks?: boolean | undefined;
  readonly skipMatchedInstall?: boolean | undefined;
}

const INSTALL_KEY = 'install';
const REPAIR_KEY = 'lockfile-only';
const FILL_KEY = 'metadata-fill';
const SYNC_KEY = 'nx-sync';
const HOOKS_KEY = 'hooks';
const NX_PROGRAM = 'nx';
const UNTRACKED_MARK = '??';
const PATHS_NAMED = 5;
const MATCHED_WHY = 'the installed modules match the lockfile';

function prepareSteps(): readonly PrepareStep[] {
  return [
    {
      key: INSTALL_KEY,
      args: ['install', '--frozen-lockfile', '--prefer-offline'],
      limitMs: 20 * MINUTE_MS,
    },
    {
      key: 'build-lint',
      args: ['nx', 'run-many', '-t', 'build', '-p', 'lint,core'],
      limitMs: 30 * MINUTE_MS,
    },
    {
      key: 'sync-website',
      args: ['nx', 'run', 'website:sync'],
      project: 'website',
      limitMs: 10 * MINUTE_MS,
    },
    { key: HOOKS_KEY, args: ['run', 'prepare'], limitMs: 5 * MINUTE_MS },
  ];
}

export const PREPARE_STEPS: readonly PrepareStep[] = Object.freeze(prepareSteps());
export const PREPARE_ATTEMPTS = 3;
const GRAPH_NOTE = ' (nx graph)';
const REPAIR_NOTE = ' (lockfile repair)';
const SYNC_NOTE = ' (sync repair)';
export const HOOK_FILE = '.husky/_/pre-push';
export const PREPARE_COMMAND = 'pnpm';

export function prepareEnv(mainClone: string, nxCacheFolder: string): Environment {
  return Object.freeze({
    ...guardVariables(`${mainClone}/${nxCacheFolder}/${GH_EMPTY_FOLDER}`),
    GH_TOKEN: undefined,
    GITHUB_TOKEN: undefined,
    NX_CACHE_DIRECTORY: `${mainClone}/${nxCacheFolder}`,
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
  });
}

function logText(step: PrepareStep, attempt: number, note: string, ran: Ran): string {
  const head = `=== ${step.key} attempt ${String(attempt)}${note}`;
  return ran.kind === 'error'
    ? `${head} not run: ${ran.text}\n`
    : `${head} exit ${String(ran.output.code)}\n${ran.output.stdout}${ran.output.stderr}\n`;
}

function stepsOf(times: PrepareTimes | undefined): readonly PrepareStep[] {
  if (times === undefined) return PREPARE_STEPS;
  return PREPARE_STEPS.map((step) => ({
    ...step,
    limitMs: times.stepMs[step.key] ?? step.limitMs,
  }));
}

function wantsStep(input: PrepareInput, key: string): boolean {
  return input.steps?.includes(key) !== false;
}

function tryExec(exec: Exec, input: PrepareInput, step: PrepareStep): Op<Ran> {
  return ranOf(
    exec({
      command: PREPARE_COMMAND,
      args: step.args,
      cwd: input.worktree,
      env: prepareEnv(input.mainClone, input.nxCacheFolder),
      timeout: step.limitMs,
      abort: input.signal,
      prepares: true,
    }),
  );
}

function tryAppend(files: RunFiles, path: string, text: string): Op<void> {
  return recover(files.appendText(path, text), { StateError: (): undefined => undefined });
}

function hookThere(files: RunFiles, path: string): Op<boolean> {
  return recover(files.exists(path), { StateError: (): boolean => false });
}

interface StepRun {
  readonly exec: Exec;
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
    const ran = await ctx.use(tryExec(work.exec, work.input, work.step));
    await ctx.use(tryAppend(work.files, work.log, logText(work.step, attempt, note, ran)));
    return aborted() ? undefined : ran;
  });
}

type Ended = 'passed' | 'failed' | 'stopped' | 'timed-out' | 'repaired' | 'sync-repaired';
type StepEnd = Ended | 'branch-fault';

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

function stepOutcome(work: StepRun): Op<StepEnd> {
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

type Tracked =
  | { readonly kind: 'read'; readonly paths: readonly string[] }
  | { readonly kind: 'unread'; readonly detail: string };

function trackedOf(git: PrepareGit, worktree: string): Op<Tracked> {
  return op('prepare-tracked-paths')(async (ctx) => {
    const read = await ctx.use(attemptGit(git.status(worktree)));
    if (!read.ok) return { kind: 'unread', detail: read.detail };
    const paths = read.value
      .filter((line) => !line.startsWith(UNTRACKED_MARK))
      .map((line) => line.slice(3));
    return { kind: 'read', paths };
  });
}

function dirtyCause(
  before: readonly string[],
  after: Tracked,
  repairs: Repairs,
): `prepare-failed: ${string}` | undefined {
  if (after.kind === 'unread')
    return `prepare-failed: the status after prepare cannot be read: ${after.detail}`;
  const changed = after.paths.filter(
    (path) =>
      !before.includes(path) &&
      !(repairs.lock && path === LOCKFILE) &&
      !(repairs.sync && tsconfigPath(path)),
  );
  if (changed.length === 0) return undefined;
  return `prepare-failed: prepare changed tracked files (${changed.slice(0, PATHS_NAMED).join(', ')})`;
}

interface Repairs {
  lock: boolean;
  sync: boolean;
}

type StepsEnd =
  | PrepareOutcome
  | { readonly kind: 'done'; readonly logs: readonly string[]; readonly repairs: Repairs };

function failureOf(step: PrepareStep, end: StepEnd, log: string): PrepareOutcome | undefined {
  if (end !== 'failed' && end !== 'timed-out') return undefined;
  const limit = end === 'timed-out' ? ` (time limit ${String(step.limitMs / MINUTE_MS)} min)` : '';
  return {
    kind: 'failed',
    cause: `prepare-failed: ${PREPARE_COMMAND} ${step.args.join(' ')}${limit}`,
    log,
  };
}

function noteRepair(repairs: Repairs, end: StepEnd): void {
  if (end === 'repaired') repairs.lock = true;
  if (end === 'sync-repaired') repairs.sync = true;
}

const STOPPED: PrepareOutcome = Object.freeze({ kind: 'stopped' });

function sparedWhy(input: PrepareInput, done: DoneSteps, step: PrepareStep): string | undefined {
  if (done.has(step.args)) return 'done before the restart';
  return input.skip?.includes(step.key) === true ? 'ready in the room pool' : undefined;
}

function matchesInstall(input: PrepareInput, step: PrepareStep): boolean {
  return step.key === INSTALL_KEY && input.times?.skipMatchedInstall === true;
}

function sparedInstall(
  files: RunFiles,
  input: PrepareInput,
  step: PrepareStep,
): Op<string | undefined> {
  const place = { git: input.git, files, worktree: input.worktree };
  return op('prepare-spared-install')(async (ctx) => {
    if (!matchesInstall(input, step)) return undefined;
    if (await ctx.use(installMatches(place))) return MATCHED_WHY;
    await ctx.use(clearInstall(place));
    return undefined;
  });
}

function sparedStep(
  files: RunFiles,
  input: PrepareInput,
  done: DoneSteps,
  step: PrepareStep,
): Op<string | undefined> {
  return op('prepare-spared-step')(
    async (ctx) =>
      sparedWhy(input, done, step) ?? (await ctx.use(sparedInstall(files, input, step))),
  );
}

function noteInstall(files: RunFiles, input: PrepareInput, step: PrepareStep): Op<void> {
  return op('prepare-note-install')(async (ctx) => {
    if (!matchesInstall(input, step)) return;
    await ctx.use(stampInstall({ git: input.git, files, worktree: input.worktree }));
  });
}

function runSteps(
  exec: Exec,
  files: RunFiles,
  run: { readonly input: PrepareInput; readonly faults: string[] },
): Op<StepsEnd> {
  const { input, faults } = run;
  return op('prepare-steps')(async (ctx) => {
    const logs: string[] = [];
    const repairs: Repairs = { lock: false, sync: false };
    const attempts = input.times?.attempts ?? PREPARE_ATTEMPTS;
    const waitsMs = input.times?.waitsMs ?? PREPARE_WAITS_MS;
    const done = await ctx.use(doneStepsOf(files, input));
    const wanted = [...stepsOf(input.times).entries()].filter(([, step]) =>
      wantsStep(input, step.key),
    );
    for (const [at, step] of wanted) {
      const log = `${input.runDir}/logs/prepare-${String(at + 1)}.log`;
      logs.push(log);
      const spared = await ctx.use(sparedStep(files, input, done, step));
      if (spared !== undefined) {
        await ctx.use(tryAppend(files, log, `=== ${step.key} skipped: ${spared}\n`));
        await ctx.use(noteInstall(files, input, step));
        await ctx.use(done.add(step.args));
        continue;
      }
      const syncOpen = !repairs.sync;
      const work = { exec, files, input, step, log, attempts, waitsMs, syncOpen, faults };
      const end = await ctx.use(stepOutcome(work));
      const cut = end === 'stopped' ? STOPPED : failureOf(step, end, log);
      if (cut !== undefined) return cut;
      noteRepair(repairs, end);
      if (end === 'branch-fault') continue;
      await ctx.use(noteInstall(files, input, step));
      await ctx.use(done.add(step.args));
    }
    return { kind: 'done', logs, repairs };
  });
}

function dropsStubs(input: PrepareInput): boolean {
  return wantsStep(input, HOOKS_KEY) && input.times?.dropEmptyHooks === true;
}

function afterSteps(
  files: RunFiles,
  input: PrepareInput,
  done: {
    readonly before: Tracked | undefined;
    readonly logs: readonly string[];
    readonly repairs: Repairs;
  },
): Op<PrepareOutcome> {
  const { before, logs, repairs } = done;
  return op('prepare-after-steps')(async (ctx) => {
    const last = logs.at(-1) ?? '';
    const wanted = wantsStep(input, HOOKS_KEY);
    if (wanted && !(await ctx.use(hookThere(files, `${input.worktree}/${HOOK_FILE}`)))) {
      return {
        kind: 'failed',
        cause: `prepare-failed: ${PREPARE_COMMAND} run prepare (no ${HOOK_FILE})`,
        log: last,
      };
    }
    if (dropsStubs(input)) await ctx.use(dropEmptyStubs(files, input.worktree));
    if (input.git === undefined || before?.kind !== 'read') return { kind: 'ready', logs };
    const cause = dirtyCause(
      before.paths,
      await ctx.use(trackedOf(input.git, input.worktree)),
      repairs,
    );
    return cause === undefined ? { kind: 'ready', logs } : { kind: 'failed', cause, log: last };
  });
}

export function prepareWorktree(
  exec: Exec,
  files: RunFiles,
  input: PrepareInput,
): Op<PrepareOutcome> {
  return op('prepare-worktree')(async (ctx) => {
    if (input.steps?.length === 0) return { kind: 'ready', logs: [] };
    const before =
      input.git === undefined ? undefined : await ctx.use(trackedOf(input.git, input.worktree));
    if (before?.kind === 'unread') {
      return {
        kind: 'failed',
        cause: `prepare-failed: the status before prepare cannot be read: ${before.detail}`,
        log: '',
      };
    }
    const faults: string[] = [];
    const steps = await ctx.use(runSteps(exec, files, { input, faults }));
    if (steps.kind !== 'done') return steps;
    const after = await ctx.use(
      afterSteps(files, input, { before, logs: steps.logs, repairs: steps.repairs }),
    );
    const fault = faults.join('\n');
    return after.kind === 'ready' && fault !== '' ? { ...after, branchFault: fault } : after;
  });
}
