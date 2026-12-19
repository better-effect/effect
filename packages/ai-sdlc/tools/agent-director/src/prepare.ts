import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from './errors.ts';
import { GH_EMPTY_FOLDER, guardVariables } from './guarded-env.ts';
import type { Environment } from './model.ts';
import type { Exec, ExecOutput } from './ports.ts';
import type { RunFiles } from './run-files.ts';

export interface PrepareStep {
  readonly key: string;
  readonly args: readonly string[];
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
type Ran =
  | { readonly kind: 'ran'; readonly output: ExecOutput }
  | { readonly kind: 'error'; readonly text: string };

function prepareSteps(): readonly PrepareStep[] {
  return [
    { key: 'install', args: ['install', '--frozen-lockfile', '--prefer-offline'] },
    { key: 'build-lint', args: ['nx', 'run-many', '-t', 'build', '-p', 'lint'] },
    { key: 'build-core', args: ['nx', 'run-many', '-t', 'build', '-p', 'core'] },
    { key: 'sync-website', args: ['nx', 'run', 'website:sync'] },
    { key: 'hooks', args: ['run', 'prepare'] },
  ];
}

export const PREPARE_STEPS: readonly PrepareStep[] = Object.freeze(prepareSteps());
export const PREPARE_ATTEMPTS = 2;
const ATTEMPT_NUMBERS: readonly number[] = Object.freeze(
  Array.from({ length: PREPARE_ATTEMPTS }, (_, at) => at + 1),
);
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

function logText(step: PrepareStep, attempt: number, ran: Ran): string {
  const head = `=== ${step.key} attempt ${String(attempt)}`;
  return ran.kind === 'error'
    ? `${head} not run: ${ran.text}\n`
    : `${head} exit ${String(ran.output.code)}\n${ran.output.stdout}${ran.output.stderr}\n`;
}

function tryExec(exec: Exec, input: PrepareInput, step: PrepareStep): Op<Ran> {
  return recover(
    map(
      exec({
        command: PREPARE_COMMAND,
        args: step.args,
        cwd: input.worktree,
        env: prepareEnv(input.mainClone, input.nxCacheFolder),
        timeout: PREPARE_LIMIT_MS,
        abort: input.signal,
      }),
      (output): Ran => ({ kind: 'ran', output }),
    ),
    { ExecError: (error: ExecError): Ran => ({ kind: 'error', text: error.message }) },
  );
}

function tryAppend(files: RunFiles, path: string, text: string): Op<void> {
  return recover(files.appendText(path, text), { StateError: (): undefined => undefined });
}

function hookThere(files: RunFiles, path: string): Op<boolean> {
  return recover(files.exists(path), { StateError: (): boolean => false });
}

export function prepareWorktree(
  exec: Exec,
  files: RunFiles,
  input: PrepareInput,
): Op<PrepareOutcome> {
  const aborted = (): boolean => input.signal.aborted;
  return op('prepare-worktree')(async (ctx) => {
    const logs: string[] = [];
    for (const [at, step] of PREPARE_STEPS.entries()) {
      const log = `${input.runDir}/logs/prepare-${String(at + 1)}.log`;
      logs.push(log);
      let passed = false;
      for (const attempt of ATTEMPT_NUMBERS) {
        if (aborted()) return { kind: 'stopped' };
        const ran = await ctx.use(tryExec(exec, input, step));
        await ctx.use(tryAppend(files, log, logText(step, attempt, ran)));
        if (aborted()) return { kind: 'stopped' };
        if (ran.kind === 'ran' && ran.output.code === 0) {
          passed = true;
          break;
        }
      }
      if (!passed) {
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
