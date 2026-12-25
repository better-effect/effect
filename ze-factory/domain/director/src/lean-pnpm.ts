import path from 'node:path';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import type { LoopDeps } from './loop-context.ts';

const PNPM = 'pnpm';
const LEAN_WORDS: readonly string[] = Object.freeze(['nx', 'run']);
export const LEAN_PNPM_ENV = Object.freeze({ pnpm_config_pm_on_fail: 'ignore' });

export function leanInput(input: ExecInput): ExecInput {
  const word = input.args.find((each) => !each.startsWith('-')) ?? '';
  if (path.basename(input.command) !== PNPM || !LEAN_WORDS.includes(word)) return input;
  return {
    ...input,
    env: { ...input.env, ...LEAN_PNPM_ENV },
    ...(input.ownEnv === undefined ? {} : { ownEnv: { ...input.ownEnv, ...LEAN_PNPM_ENV } }),
  };
}

export function leanExec(exec: Exec): Exec {
  return (input) => exec(leanInput(input));
}

export function leanDeps<D extends Pick<LoopDeps, 'exec' | 'jobs'>>(on: boolean, deps: D): D {
  if (!on) return deps;
  const { jobs } = deps;
  const exec = leanExec(deps.exec);
  if (jobs === undefined) return { ...deps, exec };
  return {
    ...deps,
    exec,
    jobs: {
      ...jobs,
      execFor: (owner) => leanExec(jobs.execFor(owner)),
      collect: (owner, input) => jobs.collect(owner, leanInput(input)),
    },
  };
}
