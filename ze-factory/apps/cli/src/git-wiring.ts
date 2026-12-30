import type { Op } from '@better-effect/kernel';
import type { Command, Environment, GitError, GitTimes } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { PLAIN_GIT, gitPort, mainCloneOf } from '@better-effect/zf-git';
import type { GitInput } from '@better-effect/zf-git';
import type { ContributeDeps } from './cli-types.ts';

export function gitInputOf(
  parts: { readonly mainClone: string; readonly exec: Exec; readonly env: Environment },
  repository: string,
  times?: GitTimes,
  defaultBranch?: string,
): GitInput {
  return {
    mainClone: parts.mainClone,
    exec: parts.exec,
    env: parts.env,
    network: { kind: 'repository', repository },
    ...(times === undefined ? {} : { times }),
    ...(defaultBranch === undefined || defaultBranch === '' ? {} : { defaultBranch }),
  };
}

export function mainCloneIn(parts: {
  readonly exec: Exec;
  readonly env: Environment;
}): (cwd: string) => Op<string, GitError> {
  return (cwd) => mainCloneOf({ cwd, exec: parts.exec, env: parts.env });
}

export function gitMakerOf(parts: {
  readonly exec: Exec;
  readonly env: Environment;
  readonly program?: Command;
}): ContributeDeps['git'] {
  return (clone, repository, extras) =>
    gitPort({
      ...gitInputOf(
        { mainClone: clone, exec: parts.exec, env: parts.env },
        repository,
        extras?.times,
        extras?.defaultBranch,
      ),
      command: extras?.times?.direct === true ? (parts.program ?? PLAIN_GIT) : PLAIN_GIT,
    });
}
