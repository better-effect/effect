import { causeOf, panic } from '@better-effect/kernel';
import { HARDENED_WORDS, hardenedEnvironment } from '@better-effect/zf-git';
import type { GitRun } from '../model.ts';
import { execAnswer } from './exec.ts';

export interface GitPin {
  readonly admin: string;
  readonly worktree: string;
}

export type GitRunOf = (base: Readonly<Record<string, string | undefined>>, pin?: GitPin) => GitRun;

export const gitRunOf: GitRunOf = (base, pin) => {
  const source = {
    PATH: process.env['PATH'],
    HOME: process.env['HOME'],
    ...Object.fromEntries(Object.entries(base).filter(([, value]) => value !== undefined)),
  };
  const pinWords =
    pin === undefined ? [] : [`--git-dir=${pin.admin}`, `--work-tree=${pin.worktree}`];
  return async (directory, args) => {
    const answered = await execAnswer(
      'git',
      ['-C', directory, ...HARDENED_WORDS, ...pinWords, ...args],
      undefined,
      args[0] === 'ls-remote'
        ? { ...hardenedEnvironment(source, { protocol: 'https' }), GIT_ALLOW_PROTOCOL: undefined }
        : hardenedEnvironment(source),
    );
    return answered.kind === 'ok' ? answered.value : panic(causeOf(answered));
  };
};

export const gitRun: GitRun = async (directory, args) => gitRunOf(process.env)(directory, args);
