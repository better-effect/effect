import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran, Exec } from '@better-effect/zf-ports';
import { GH_EMPTY_FOLDER, guardVariables } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';

export interface PrepareStep {
  readonly key: string;
  readonly args: readonly string[];
  readonly project?: string;
}
export type PrepareOutcome =
  | { readonly kind: 'ready'; readonly logs: readonly string[] }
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
  readonly signal: StopSignal;
}

function prepareSteps(): readonly PrepareStep[] {
  return [
    { key: 'install', args: ['install', '--frozen-lockfile', '--prefer-offline'] },
    { key: 'build-lint', args: ['nx', 'run-many', '-t', 'build', '-p', 'lint'] },
    { key: 'build-core', args: ['nx', 'run-many', '-t', 'build', '-p', 'core'] },
    { key: 'sync-website', args: ['nx', 'run', 'website:sync'], project: 'website' },
    { key: 'hooks', args: ['run', 'prepare'] },
  ];
}

export const PREPARE_STEPS: readonly PrepareStep[] = Object.freeze(prepareSteps());
export const PREPARE_ATTEMPTS = 2;
const ATTEMPT_NUMBERS: readonly number[] = Object.freeze(
  Array.from({ length: PREPARE_ATTEMPTS }, (_, at) => at + 1),
);
export const NX_GRAPH_ERRORS: readonly string[] = Object.freeze([
  'Failed to process the project graph',
  'Unable to create nodes',
]);
export const NX_LINE_ERRORS: readonly string[] = Object.freeze(["Cannot find project '"]);
const NX_LINE_MARK = 'NX ';
const GRAPH_ATTEMPT = PREPARE_ATTEMPTS + 1;
const GRAPH_NOTE = ' (nx graph)';
export const PREPARE_LIMIT_MS = 7_200_000;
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

function tryExec(exec: Exec, input: PrepareInput, step: PrepareStep): Op<Ran> {
  return ranOf(
    exec({
      command: PREPARE_COMMAND,
      args: step.args,
      cwd: input.worktree,
      env: prepareEnv(input.mainClone, input.nxCacheFolder),
      timeout: PREPARE_LIMIT_MS,
      abort: input.signal,
    }),
  );
}

function tryAppend(files: RunFiles, path: string, text: string): Op<void> {
  return recover(files.appendText(path, text), { StateError: (): undefined => undefined });
}

function hookThere(files: RunFiles, path: string): Op<boolean> {
  return recover(files.exists(path), { StateError: (): boolean => false });
}

function nxLinesOf(ran: Ran): readonly string[] {
  if (ran.kind !== 'ran' || ran.output.code === 0) return [];
  return `${ran.output.stdout}${ran.output.stderr}`
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(NX_LINE_MARK));
}

function graphFailed(ran: Ran): boolean {
  if (ran.kind !== 'ran' || ran.output.code === 0) return false;
  const printed = `${ran.output.stdout}${ran.output.stderr}`;
  if (NX_GRAPH_ERRORS.some((text) => printed.includes(text))) return true;
  return nxLinesOf(ran).some((line) => NX_LINE_ERRORS.some((text) => line.includes(text)));
}

function projectAbsent(step: PrepareStep, ran: Ran): boolean {
  if (step.project === undefined) return false;
  const text = `Cannot find project '${step.project}'`;
  return nxLinesOf(ran).some((line) => line.includes(text));
}

function passedRan(ran: Ran): boolean {
  return ran.kind === 'ran' && ran.output.code === 0;
}

interface StepRun {
  readonly exec: Exec;
  readonly files: RunFiles;
  readonly input: PrepareInput;
  readonly step: PrepareStep;
  readonly log: string;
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

type StepEnd = 'passed' | 'failed' | 'stopped';

function stepOutcome(work: StepRun): Op<StepEnd> {
  return op('prepare-step')(async (ctx) => {
    let last: Ran | undefined;
    for (const attempt of ATTEMPT_NUMBERS) {
      last = await ctx.use(attemptOf(work, attempt, ''));
      if (last === undefined) return 'stopped';
      if (passedRan(last)) return 'passed';
    }
    if (last === undefined || !graphFailed(last)) return 'failed';
    const extra = await ctx.use(attemptOf(work, GRAPH_ATTEMPT, GRAPH_NOTE));
    if (extra === undefined) return 'stopped';
    if (passedRan(extra)) return 'passed';
    if (!projectAbsent(work.step, extra)) return 'failed';
    const skipped = `=== ${work.step.key} skipped: the branch has no project ${work.step.project ?? ''}\n`;
    await ctx.use(tryAppend(work.files, work.log, skipped));
    return 'passed';
  });
}

export function prepareWorktree(
  exec: Exec,
  files: RunFiles,
  input: PrepareInput,
): Op<PrepareOutcome> {
  return op('prepare-worktree')(async (ctx) => {
    const logs: string[] = [];
    for (const [at, step] of PREPARE_STEPS.entries()) {
      const log = `${input.runDir}/logs/prepare-${String(at + 1)}.log`;
      logs.push(log);
      const end = await ctx.use(stepOutcome({ exec, files, input, step, log }));
      if (end === 'stopped') return { kind: 'stopped' };
      if (end === 'failed') {
        return {
          kind: 'failed',
          cause: `prepare-failed: ${PREPARE_COMMAND} ${step.args.join(' ')}`,
          log,
        };
      }
    }
    const hook = await ctx.use(hookThere(files, `${input.worktree}/${HOOK_FILE}`));
    if (hook) return { kind: 'ready', logs };
    return {
      kind: 'failed',
      cause: `prepare-failed: ${PREPARE_COMMAND} run prepare (no ${HOOK_FILE})`,
      log: logs.at(-1) ?? '',
    };
  });
}
