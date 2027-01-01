import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran, Exec } from '@better-effect/zf-ports';
import { GH_EMPTY_FOLDER, MINUTE_MS, attemptGit, guardVariables } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { LOCKFILE } from './lockfile-repair.ts';
import { PREPARE_WAITS_MS } from './prepare-ran.ts';
import { tsconfigPath } from './sync-repair.ts';
import { clearInstall, installMatches, stampInstall } from './install-match.ts';
import type { PrepareGit } from './install-match.ts';
import { dropEmptyStubs } from './hook-stubs.ts';
import { doneStepsOf } from './prepare-done.ts';
import type { DoneSteps } from './prepare-done.ts';
import { INSTALL_KEY, tryAppend, stepOutcome } from './prepare-attempt.ts';
import type { StepEnd } from './prepare-attempt.ts';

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

const HOOKS_KEY = 'hooks';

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

function hookThere(files: RunFiles, path: string): Op<boolean> {
  return recover(files.exists(path), { StateError: (): boolean => false });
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
      const work = { exec, tryExec, files, input, step, log, attempts, waitsMs, syncOpen, faults };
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
